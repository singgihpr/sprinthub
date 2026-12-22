import React, { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";

// Choose a new password from an emailed reset link, then sign in again.
export default function ResetPassword() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get(`/auth/reset-password/${token}`)
      .then(({ data }) => setEmail(data.email))
      .catch((err) => setLoadError(formatApiErrorDetail(err.response?.data?.detail)));
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    if (password !== confirm) { setError("Passwords do not match"); return; }
    setError(""); setBusy(true);
    try {
      await api.post(`/auth/reset-password/${token}`, { password });
      localStorage.removeItem("access_token"); // sessions from before the reset no longer work
      toast.success("Password changed. Sign in with your new password.");
      navigate("/login", { replace: true });
    } catch (err) {
      setError(formatApiErrorDetail(err.response?.data?.detail));
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <Card className="w-full max-w-md p-8 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border-slate-200">
        <div className="flex items-center gap-2 mb-6">
          <img src="/favicon.svg" alt="" className="w-6 h-6" />
          <span className="font-display font-semibold">SprintHub</span>
        </div>
        {!email && !loadError && <p className="text-sm text-slate-500">Checking link…</p>}
        {loadError && (
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">Link unavailable</h2>
            <p data-testid="reset-error" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2 mt-4">{loadError}</p>
            <p className="text-sm text-slate-500 mt-4">Reset links work once and expire after 1 hour. <Link to="/login" className="text-indigo-600 hover:underline">Request a new one</Link>.</p>
          </div>
        )}
        {email && (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Choose a new password</h2>
              <p className="text-sm text-slate-500 mt-2">For <span className="font-medium text-slate-700">{email}</span>. You will be signed out everywhere else.</p>
            </div>
            <div>
              <Label htmlFor="reset-password">New password</Label>
              <Input id="reset-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                required minLength={6} className="mt-1.5" data-testid="reset-password" />
            </div>
            <div>
              <Label htmlFor="reset-confirm">Confirm password</Label>
              <Input id="reset-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
                required minLength={6} className="mt-1.5" data-testid="reset-confirm" />
            </div>
            {error && <div data-testid="reset-error" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</div>}
            <Button type="submit" disabled={busy} className="w-full h-11 bg-indigo-600 hover:bg-indigo-700" data-testid="reset-submit">
              {busy ? "Saving…" : "Save new password"}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

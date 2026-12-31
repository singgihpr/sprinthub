import React, { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DotsThree, MagnifyingGlass, Prohibit, CheckCircle, UserPlus } from "@phosphor-icons/react";
import { cap, initials, personName } from "@/lib/tasks";

const SIGN_IN = { google: "Google", password: "Password", invited: "Invited" };
const ROLES = ["owner", "admin", "manager", "member", "guest"].map((r) => ({ value: r, label: cap(r) }));

// Superadmin only: every account in the system, whichever workspace it is in.
export default function AllUsers() {
  const { user } = useAuth();
  const allowed = Boolean(user?.is_superadmin);
  const [data, setData] = useState(null); // { users, orgs }
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(null); // { user, org_id, role }
  const [disabling, setDisabling] = useState(null); // user awaiting confirmation

  const load = () => api.get("/admin/users").then((r) => setData(r.data)).catch((e) => toast.error(formatApiErrorDetail(e.response?.data?.detail)));
  useEffect(() => { if (allowed) load(); }, [allowed]);
  if (!allowed) return <Navigate to="/dashboard" replace />;

  const run = async (request, done) => {
    try {
      await request;
      toast.success(done);
      setAdding(null);
      load();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    }
  };
  const setDisabled = (u, disabled) => run(api.patch(`/admin/users/${u.user_id}`, { disabled }), `${personName(u)} ${disabled ? "disabled" : "enabled"}`);
  const addToOrg = () => run(api.post(`/admin/users/${adding.user.user_id}/orgs`, { org_id: adding.org_id, role: adding.role }), `${personName(adding.user)} added to the workspace`);

  const q = query.trim().toLowerCase();
  const users = (data?.users || []).filter((u) => !q || [u.name, u.email, ...u.orgs.map((o) => o.name)].some((x) => (x || "").toLowerCase().includes(q)));

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Superadmin</div>
        <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">All Users</h1>
        <p className="text-sm text-slate-500 mt-2" data-testid="all-users-count">
          {data ? `${data.users.length} accounts in ${data.orgs.length} workspaces, newest first.` : "Loading…"}
        </p>
      </div>

      <div className="relative w-full sm:w-80">
        <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email or workspace…" className="pl-9 h-10" data-testid="all-users-search" />
      </div>

      <Card className="border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left px-6 py-3 font-medium">User</th>
              <th className="text-left px-6 py-3 font-medium">Workspaces</th>
              <th className="text-left px-6 py-3 font-medium">Sign-in</th>
              <th className="text-left px-6 py-3 font-medium hidden sm:table-cell">Registered</th>
              <th className="px-6 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.user_id} className="border-t border-slate-100 hover:bg-slate-50/50" data-testid={`user-row-${u.user_id}`}>
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-9 w-9">
                      <AvatarImage src={u.picture} />
                      <AvatarFallback className="bg-indigo-100 text-indigo-700 text-xs">{initials(u)}</AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="font-medium text-slate-900">
                        {u.name || "—"}
                        {u.is_superadmin && <Badge className="ml-2 bg-indigo-600">Superadmin</Badge>}
                        {u.disabled && <Badge variant="outline" className="ml-2 text-red-600 border-red-300 bg-red-50">Disabled</Badge>}
                      </div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4">
                  <div className="flex flex-wrap gap-1">
                    {u.orgs.map((o) => <Badge key={o.org_id} variant="secondary" className="font-normal">{o.name} · {cap(o.role)}</Badge>)}
                    {u.orgs.length === 0 && <span className="text-xs text-slate-400">None</span>}
                  </div>
                </td>
                <td className="px-6 py-4 text-slate-600">{SIGN_IN[u.sign_in]}</td>
                <td className="px-6 py-4 text-slate-500 text-xs whitespace-nowrap hidden sm:table-cell">{u.created_at?.slice(0, 10) || "—"}</td>
                <td className="px-4 py-4 text-right">
                  {!u.is_superadmin && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={`Actions for ${personName(u)}`} data-testid={`user-actions-${u.user_id}`}>
                          <DotsThree size={18} weight="bold" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setAdding({ user: u, org_id: "", role: "member" })} data-testid="user-add-to-org">
                          <UserPlus size={15} className="mr-2" /> Add to workspace
                        </DropdownMenuItem>
                        {u.disabled ? (
                          <DropdownMenuItem onSelect={() => setDisabled(u, false)} data-testid="user-enable"><CheckCircle size={15} className="mr-2" /> Enable account</DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem className="text-red-600 focus:text-red-600" onSelect={() => setDisabling(u)} data-testid="user-disable"><Prohibit size={15} className="mr-2" /> Disable account</DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </td>
              </tr>
            ))}
            {data && users.length === 0 && <tr><td colSpan={5} className="px-6 py-10 text-center text-slate-500">No users found.</td></tr>}
          </tbody>
        </table>
      </Card>

      <AlertDialog open={Boolean(disabling)} onOpenChange={(o) => !o && setDisabling(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disable {disabling && personName(disabling)}?</AlertDialogTitle>
            <AlertDialogDescription>
              They are signed out of every workspace and cannot sign in, with Google or a password. A running timer is stopped and saved. Their tasks and history stay, and you can enable the account again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={() => setDisabled(disabling, true)} data-testid="user-disable-confirm">Disable</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={Boolean(adding)} onOpenChange={(o) => !o && setAdding(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add {adding && personName(adding.user)} to a workspace</DialogTitle></DialogHeader>
          {adding && (
            <div className="space-y-3">
              <div><Label>Workspace</Label>
                <Combobox value={adding.org_id} onValueChange={(v) => setAdding({ ...adding, org_id: v })} placeholder="Select workspace" className="mt-1.5" data-testid="add-org-select"
                  options={data.orgs.filter((o) => !adding.user.orgs.some((x) => x.org_id === o.org_id)).map((o) => ({ value: o.org_id, label: o.name }))} />
              </div>
              <div><Label>Role</Label>
                <Combobox value={adding.role} onValueChange={(v) => setAdding({ ...adding, role: v })} options={ROLES} className="mt-1.5" data-testid="add-org-role" />
              </div>
              <Button className="w-full bg-indigo-600 hover:bg-indigo-700" disabled={!adding.org_id || !adding.role} onClick={addToOrg} data-testid="add-org-submit">Add to workspace</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, GitBranch } from "@phosphor-icons/react";
import { api } from "@/lib/api";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";

// GitHub / GitLab webhooks for the workspace (owner/admin only): turn on, make a secret,
// copy the webhook URLs, choose the automatic status changes.
export default function IntegrationSettings({ orgId }) {
  const [cfg, setCfg] = useState(null);
  const [secret, setSecret] = useState("");
  const base = `/orgs/${orgId}/integrations`;
  useEffect(() => { api.get(base).then(({ data }) => setCfg(data)).catch(() => setCfg(null)); }, [base]);
  if (!cfg) return null;

  const update = async (fields) => setCfg((await api.patch(base, fields)).data);
  const rotate = async () => {
    if (cfg.has_secret && !window.confirm("Make a new secret? The current one stops working; update it in GitHub/GitLab.")) return;
    setSecret((await api.post(`${base}/secret`)).data.secret);
    setCfg({ ...cfg, has_secret: true });
  };
  const copy = (text) => navigator.clipboard.writeText(text).then(() => toast.success("Copied"));
  const url = (p) => `${window.location.origin}/api/integrations/${p}/${orgId}`;
  const row = (label, value) => (
    <div className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-xs text-slate-500">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded bg-slate-100 px-2 py-1 text-xs text-slate-700">{value}</code>
      <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => copy(value)} aria-label={`Copy ${label}`}><Copy size={14} /></Button>
    </div>
  );

  return (
    <section className="min-w-0 space-y-3 border-t border-slate-100 pt-4" data-testid="integration-settings">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"><GitBranch size={16} /> GitHub & GitLab</span>
        <Switch checked={cfg.enabled} onCheckedChange={(v) => update({ enabled: v })} data-testid="integration-enabled" aria-label="Enable GitHub and GitLab" />
      </div>
      <p className="text-xs text-slate-500">Mention a task key such as WEB-12 in a commit, branch or pull/merge request and it shows on that task.</p>
      {cfg.enabled && (
        <>
          {row("GitHub", url("github"))}
          {row("GitLab", url("gitlab"))}
          {secret ? row("Secret", secret) : (
            <Button type="button" variant="outline" size="sm" onClick={rotate} data-testid="integration-secret">
              {cfg.has_secret ? "Make a new secret" : "Make a secret"}
            </Button>
          )}
          {secret && <p className="text-xs text-amber-600">Copy the secret now; it is not shown again.</p>}
          <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600">
            <li>GitHub: repo Settings › Webhooks › Add webhook. Payload URL = GitHub URL, content type application/json, Secret = the secret, events: Pushes and Pull requests.</li>
            <li>GitLab: project Settings › Webhooks. URL = GitLab URL, Secret token = the secret, triggers: Push events and Merge request events.</li>
          </ol>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <Switch checked={cfg.auto_progress} onCheckedChange={(v) => update({ auto_progress: v })} data-testid="integration-auto-progress" />
            Opening a pull/merge request moves a To Do task to In Progress
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <Switch checked={cfg.auto_done} onCheckedChange={(v) => update({ auto_done: v })} data-testid="integration-auto-done" />
            “Fixes WEB-12” in a merged request or on the default branch marks the task done
          </label>
        </>
      )}
    </section>
  );
}

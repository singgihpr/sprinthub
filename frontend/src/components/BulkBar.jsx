import React, { useState } from "react";
import { toast } from "sonner";
import { Trash, X } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Combobox } from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cap, personName, unionStatuses } from "@/lib/tasks";

const PRIORITIES = ["low", "medium", "high", "urgent"];

// Floating bar for the tasks ticked in the List: change status, priority, sprint,
// assignees or due date of all of them at once, or delete them.
export default function BulkBar({ tasks, projects, members, sprints, onClear, reload }) {
  const { currentOrg } = useOrg();
  const [busy, setBusy] = useState(false);
  const ids = tasks.map((t) => t.task_id);
  const projectIds = new Set(tasks.map((t) => t.project_id));
  const inProjects = projects.filter((p) => projectIds.has(p.project_id));

  const run = async (path, body, verb) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/orgs/${currentOrg.org_id}/bulk/tasks${path}`, { task_ids: ids, ...body });
      const done = (data.updated || data.deleted || []).length;
      if (done) toast.success(`${verb} ${done} task${done > 1 ? "s" : ""}`);
      if (data.errors.length) {
        const names = Object.fromEntries(tasks.map((t) => [t.task_id, t.title]));
        toast.error(`${data.errors.length} skipped: ${data.errors.slice(0, 3).map((e) => `${names[e.task_id] || "task"} (${e.detail})`).join("; ")}`);
      }
      if (path) onClear(); // after delete the selection is gone
      reload();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    } finally {
      setBusy(false);
    }
  };
  const update = (body) => run("", body, "Updated");
  const remove = () => {
    if (window.confirm(`Delete ${ids.length} task${ids.length > 1 ? "s" : ""} and their subtasks?`)) run("/delete", {}, "Deleted");
  };

  const pick = "h-9 w-36 bg-white";
  return (
    <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 w-[min(96vw,980px)]" data-testid="bulk-bar">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xl">
        <span className="text-sm font-medium text-slate-900 mr-1" data-testid="bulk-count">{ids.length} selected</span>
        <Combobox value="" placeholder="Status…" disabled={busy} className={pick} data-testid="bulk-status"
          options={unionStatuses(inProjects).map((s) => ({ value: s.key, label: s.label }))} onValueChange={(v) => v && update({ status: v })} />
        <Combobox value="" placeholder="Priority…" disabled={busy} className={pick} data-testid="bulk-priority"
          options={PRIORITIES.map((p) => ({ value: p, label: cap(p) }))} onValueChange={(v) => v && update({ priority: v })} />
        <Combobox value="" placeholder="Sprint…" disabled={busy} className={pick} data-testid="bulk-sprint"
          options={[{ value: "__backlog__", label: "Backlog (no sprint)" }, ...sprints.filter((s) => projectIds.has(s.project_id)).map((s) => ({ value: s.sprint_id, label: s.name }))]}
          onValueChange={(v) => v && update({ sprint_id: v === "__backlog__" ? "" : v })} />
        <Combobox value="" placeholder="Add assignee…" disabled={busy} className={pick} data-testid="bulk-assign"
          options={members.map((m) => ({ value: m.user_id, label: personName(m) }))} onValueChange={(v) => v && update({ add_assignee_ids: [v] })} />
        <Combobox value="" placeholder="Remove assignee…" disabled={busy} className={pick} data-testid="bulk-unassign"
          options={members.map((m) => ({ value: m.user_id, label: personName(m) }))} onValueChange={(v) => v && update({ remove_assignee_ids: [v] })} />
        <Input type="date" aria-label="Due date" title="Set due date" disabled={busy} className="h-9 w-36" data-testid="bulk-due"
          onChange={(e) => update({ due_date: e.target.value })} />
        <Button variant="outline" size="sm" className="h-9 gap-1.5 text-red-600 hover:bg-red-50" disabled={busy} onClick={remove} data-testid="bulk-delete">
          <Trash size={14} /> Delete
        </Button>
        <Button variant="ghost" size="sm" className="h-9 w-9 p-0 ml-auto" onClick={onClear} aria-label="Clear selection" data-testid="bulk-clear"><X size={16} /></Button>
      </div>
    </div>
  );
}

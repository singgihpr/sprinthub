import React, { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Progress } from "@/components/ui/progress";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import IconAction from "@/components/IconAction";
import TaskComments from "@/components/TaskComments";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Play, Trash, LinkSimple, Clock, ArrowsClockwise } from "@phosphor-icons/react";

const STATUS = [
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "review", label: "In Review" },
  { value: "done", label: "Done" },
];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const PRIORITY = ["low", "medium", "high", "urgent"].map((v) => ({ value: v, label: cap(v) }));
const TYPE = ["task", "routine", "bug", "story"].map((v) => ({ value: v, label: cap(v) }));

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
const fmtMin = (m) => `${Math.floor(m / 60)}h ${m % 60}m`;
const initials = (m) => (m?.name || m?.email || "?").slice(0, 2).toUpperCase();

function Field({ label, children }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-3 min-h-9">
      <span className="text-sm text-slate-500">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export default function TaskDetailPanel({ task, open, onOpenChange, projects, members, sprints, onChanged }) {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const [t, setT] = useState(task);
  const [entries, setEntries] = useState([]);
  const [log, setLog] = useState({ minutes: "", note: "" });

  useEffect(() => { setT(task); }, [task]);

  const loadEntries = useCallback(async () => {
    if (!task || !currentOrg) return;
    const { data } = await api.get(`/orgs/${currentOrg.org_id}/time-entries`, { params: { task_id: task.task_id } });
    setEntries(data);
  }, [task?.task_id, currentOrg]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (open) loadEntries(); }, [open, loadEntries]);

  if (!t) return null;

  const base = `/orgs/${currentOrg.org_id}/tasks/${t.task_id}`;
  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const project = projects.find((p) => p.project_id === t.project_id);
  const sprint = sprints.find((s) => s.sprint_id === t.sprint_id);
  const creator = memberMap[t.created_by];

  // Save one or more fields at once; roll back on failure.
  const save = async (fields) => {
    const prev = t;
    setT({ ...t, ...fields });
    try {
      const { data } = await api.patch(base, fields);
      setT(data);
      onChanged?.();
    } catch {
      setT(prev);
      toast.error("Could not save the change");
    }
  };
  const saveText = (key, value) => {
    const v = key === "title" ? value.trim() : value;
    if (key === "title" && !v) { setT({ ...t, title: task.title }); return; }
    if (v !== task[key]) save({ [key]: v });
  };

  const startTimer = async () => {
    await api.post(`/orgs/${currentOrg.org_id}/timer/start`, { task_id: t.task_id });
    window.dispatchEvent(new Event("timer-changed"));
    toast.success("Timer started");
  };
  const copyLink = async () => {
    const url = `${window.location.origin}/tasks?task=${t.task_id}`;
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  };
  const del = async () => {
    if (!window.confirm("Delete this task?")) return;
    await api.delete(base);
    onOpenChange(false);
    onChanged?.();
  };
  const logTime = async (e) => {
    e.preventDefault();
    const minutes = parseInt(log.minutes, 10);
    if (!minutes || minutes <= 0) return;
    await api.post(`/orgs/${currentOrg.org_id}/time-entries`, { task_id: t.task_id, minutes, note: log.note });
    setLog({ minutes: "", note: "" });
    setT({ ...t, logged_minutes: (t.logged_minutes || 0) + minutes });
    loadEntries();
    onChanged?.();
  };

  const logged = t.logged_minutes || 0;
  const estimateMin = (t.estimate_hours || 0) * 60;
  const sprintOptions = [
    { value: "", label: "Backlog" },
    ...sprints.filter((s) => s.project_id === t.project_id).map((s) => ({ value: s.sprint_id, label: s.name })),
  ];
  const memberOptions = [{ value: "", label: "Unassigned" }, ...members.map((m) => ({ value: m.user_id, label: m.name || m.email }))];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl p-0 flex flex-col gap-0" data-testid="task-detail-panel">
        {/* Header */}
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 pr-12">
          <div className="min-w-0 flex-1 text-xs text-slate-500 truncate">
            <span className="font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mr-1.5">{project?.key || "—"}</span>
            {project?.name} <span className="mx-1">›</span> {sprint?.name || "Backlog"}
          </div>
          {canEdit && <IconAction label="Start timer" onClick={startTimer} data-testid="detail-start-timer"><Play size={16} /></IconAction>}
          <IconAction label="Copy link" onClick={copyLink} data-testid="detail-copy-link"><LinkSimple size={16} /></IconAction>
          {canEdit && <IconAction label="Delete task" onClick={del} className="hover:text-red-600" data-testid="detail-delete"><Trash size={16} /></IconAction>}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* Title & description */}
          <div>
            <SheetTitle className="sr-only">{t.title}</SheetTitle>
            <SheetDescription className="sr-only">Task details</SheetDescription>
            <Textarea
              value={t.title} rows={1} readOnly={!canEdit}
              onChange={(e) => setT({ ...t, title: e.target.value })}
              onBlur={(e) => canEdit && saveText("title", e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
              className="text-xl md:text-xl font-semibold text-slate-900 border-transparent shadow-none px-2 -mx-2 resize-none min-h-0 hover:border-slate-200 focus-visible:border-slate-300"
              data-testid="detail-title"
            />
          </div>

          <div className="space-y-1">
            <fieldset disabled={!canEdit} className="space-y-1 min-w-0">
              <Field label="Status">
                <Combobox value={t.status} onValueChange={(v) => save({ status: v })} options={STATUS} className="h-9" data-testid="detail-status" />
              </Field>
              <Field label="Assignee">
                <Combobox value={t.assignee_id || ""} onValueChange={(v) => save({ assignee_id: v || null })} options={memberOptions} className="h-9" data-testid="detail-assignee" />
              </Field>
              <Field label="Priority">
                <Combobox value={t.priority} onValueChange={(v) => save({ priority: v })} options={PRIORITY} className="h-9" />
              </Field>
              <Field label="Type">
                <Combobox value={t.type || "task"} onValueChange={(v) => save({ type: v })} options={TYPE} className="h-9" />
              </Field>
              <Field label="Sprint">
                <Combobox value={t.sprint_id || ""} onValueChange={(v) => save({ sprint_id: v || null })} options={sprintOptions} className="h-9" />
              </Field>
              <Field label="Dates">
                <div className="flex items-center gap-2">
                  <Input type="date" value={t.start_date || ""} onChange={(e) => save({ start_date: e.target.value || null })} className="h-9" aria-label="Start date" />
                  <span className="text-slate-400">→</span>
                  <Input type="date" value={t.due_date || ""} onChange={(e) => save({ due_date: e.target.value || null })} className="h-9" aria-label="Due date" />
                </div>
              </Field>
              <Field label="Estimate">
                <Input type="number" step="0.5" min="0" value={t.estimate_hours ?? 0} className="h-9 w-28"
                  onChange={(e) => setT({ ...t, estimate_hours: e.target.value })}
                  onBlur={(e) => { const v = parseFloat(e.target.value) || 0; if (v !== task.estimate_hours) save({ estimate_hours: v }); }}
                  aria-label="Estimate in hours" />
              </Field>
            </fieldset>
            {t.recurring_id && t.repeat && t.repeat !== "none" && (
              <Field label="Repeats">
                <span className="text-sm text-slate-700 inline-flex items-center gap-1.5"><ArrowsClockwise size={14} /> {cap(t.repeat)}</span>
              </Field>
            )}
          </div>

          {/* Description */}
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Description</h3>
            <Textarea
              rows={5} value={t.description || ""} readOnly={!canEdit}
              placeholder={canEdit ? "Add a description…" : "No description"}
              onChange={(e) => setT({ ...t, description: e.target.value })}
              onBlur={(e) => canEdit && saveText("description", e.target.value)}
              data-testid="detail-description"
            />
          </section>

          {/* Time tracking */}
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5"><Clock size={16} /> Time tracking</h3>
            <div className="flex items-baseline justify-between text-sm mb-1.5">
              <span className="text-slate-900 font-medium" data-testid="detail-logged">{fmtMin(logged)} logged</span>
              <span className="text-slate-500">{estimateMin ? `of ${t.estimate_hours}h estimate` : "No estimate"}</span>
            </div>
            {estimateMin > 0 && (
              <Progress value={Math.min(100, (logged / estimateMin) * 100)} className={`h-2 ${logged > estimateMin ? "[&>div]:bg-red-500" : ""}`} />
            )}
            {canEdit && (
              <form onSubmit={logTime} className="flex gap-2 mt-3">
                <Input type="number" min="1" placeholder="Minutes" value={log.minutes} onChange={(e) => setLog({ ...log, minutes: e.target.value })} className="h-9 w-28" aria-label="Minutes" data-testid="detail-log-minutes" />
                <Input placeholder="Note (optional)" value={log.note} onChange={(e) => setLog({ ...log, note: e.target.value })} className="h-9 flex-1" aria-label="Note" />
                <Button type="submit" variant="outline" className="h-9" data-testid="detail-log-btn">Log time</Button>
              </form>
            )}
            {entries.length > 0 && (
              <ul className="mt-3 divide-y divide-slate-100 border border-slate-200 rounded-md max-h-56 overflow-y-auto" data-testid="detail-entries">
                {entries.map((e) => {
                  const m = memberMap[e.user_id];
                  return (
                    <li key={e.entry_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <Avatar className="h-6 w-6"><AvatarImage src={m?.picture} /><AvatarFallback className="text-[10px] bg-indigo-100 text-indigo-700">{initials(m)}</AvatarFallback></Avatar>
                      <span className="text-slate-700 truncate flex-1">{m?.name || m?.email || "Unknown"}{e.note ? <span className="text-slate-500"> · {e.note}</span> : null}</span>
                      <span className="text-slate-500 shrink-0">{e.date}</span>
                      <span className="font-medium text-slate-900 w-16 text-right shrink-0">{fmtMin(e.minutes)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Details */}
          <section className="text-xs text-slate-500 space-y-1 border-t border-slate-100 pt-4">
            <p>Created {fmtDate(t.created_at)}{creator ? ` by ${creator.name || creator.email}` : ""}</p>
            <p>Updated {fmtDate(t.updated_at)}</p>
            {t.status === "done" && t.completed_at && <p>Completed {fmtDate(t.completed_at)}</p>}
          </section>

          {/* Comments */}
          <section>
            <TaskComments taskId={t.task_id} members={members} />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

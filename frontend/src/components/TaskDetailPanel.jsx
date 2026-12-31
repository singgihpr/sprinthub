import React, { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Progress } from "@/components/ui/progress";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import IconAction from "@/components/IconAction";
import TaskComments from "@/components/TaskComments";
import PeoplePicker, { AvatarStack } from "@/components/PeoplePicker";
import ProjectPicker from "@/components/ProjectPicker";
import TagPicker from "@/components/TagPicker";
import RichTextEditor from "@/components/RichTextEditor";
import TaskAttachments from "@/components/TaskAttachments";
import TaskDevLinks from "@/components/TaskDevLinks";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { parseDuration, todayISO, timerSwitchedMessage, cap, assigneesOf, extraProjectsOf, projectMapOf, initials, describeActivity, blockersOf, scheduleClashesOf, shiftAfter, isDone, statusesOf, statusMeta, firstStatus, unionStatuses, taskKey } from "@/lib/tasks";
import {
  Play, Trash, LinkSimple, Clock, ArrowsClockwise, ListChecks, TreeStructure, ClockCounterClockwise, X,
  CaretUp, CaretDown, ArrowsOut, ArrowLeft, DotsThree, Copy, BookmarkSimple, Eye, LinkBreak, Lock, PencilSimple, WarningCircle,
} from "@phosphor-icons/react";

const PRIORITY = ["low", "medium", "high", "urgent"].map((v) => ({ value: v, label: cap(v) }));
const TYPE = ["task", "routine", "bug", "story"].map((v) => ({ value: v, label: cap(v) }));

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
const fmtMin = (m) => `${Math.floor(m / 60)}h ${m % 60}m`;

function Field({ label, children }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-3 min-h-9">
      <span className="text-sm text-slate-500">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

// Text, number, date or URL custom field: saved when it loses focus.
function CustomInput({ field, value, onSave }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => { setV(value ?? ""); }, [value]);
  const type = { number: "number", date: "date", url: "url" }[field.type] || "text";
  return (
    <div className="flex items-center gap-2">
      <Input type={type} value={v} onChange={(e) => setV(e.target.value)} className="h-9" aria-label={field.name}
        onBlur={() => String(v) !== String(value ?? "") && onSave(v)} data-testid={`detail-cf-${field.id}`}
        placeholder={field.type === "url" ? "https://…" : ""} />
      {field.type === "url" && value && <a href={value} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-600 hover:underline shrink-0">Open</a>}
    </div>
  );
}

// The task detail: used in the side panel and on the full page (/tasks/:taskId).
export function TaskDetail({ task, allTasks = [], navList = [], onOpenTask, onClose, variant = "panel", projects, members, sprints, onChanged }) {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const navigate = useNavigate();
  const canEdit = currentOrg?.role !== "guest";
  const [t, setT] = useState(task);
  const [entries, setEntries] = useState([]);
  const [log, setLog] = useState({ duration: "", note: "", date: todayISO() });
  const [editing, setEditing] = useState(null); // { entry_id, duration, note, date }
  const [activity, setActivity] = useState([]);
  const [linkedDocs, setLinkedDocs] = useState([]);
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [newSubtask, setNewSubtask] = useState("");

  // Saves run one after another so they reach the server in order.
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  // A list reload must not overwrite edits that are still being saved.
  useEffect(() => { if (pending.current === 0) setT(task); }, [task]);

  const loadEntries = useCallback(async () => {
    if (!task || !currentOrg) return;
    const { data } = await api.get(`/orgs/${currentOrg.org_id}/time-entries`, { params: { task_id: task.task_id } });
    setEntries(data);
  }, [task?.task_id, currentOrg]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadActivity = useCallback(async () => {
    if (!task || !currentOrg) return;
    const { data } = await api.get(`/orgs/${currentOrg.org_id}/tasks/${task.task_id}/activity`);
    setActivity(data);
  }, [task?.task_id, currentOrg]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadEntries(); loadActivity(); setShowAllActivity(false); }, [loadEntries, loadActivity]);
  useEffect(() => {
    if (!task || !currentOrg) return;
    api.get(`/orgs/${currentOrg.org_id}/docs`, { params: { task_id: task.task_id } }).then(({ data }) => setLinkedDocs(data)).catch(() => setLinkedDocs([]));
  }, [task?.task_id, currentOrg]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard: J / K open the next / previous task of the list, E edits the title.
  useEffect(() => {
    const onKey = (e) => {
      const el = e.target;
      if (!t || e.metaKey || e.ctrlKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      const i = navList.findIndex((x) => x.task_id === t.task_id);
      const k = e.key.toLowerCase();
      if (k === "j" && i >= 0 && i < navList.length - 1) onOpenTask?.(navList[i + 1]);
      else if (k === "k" && i > 0) onOpenTask?.(navList[i - 1]);
      else if (k === "e") {
        const title = document.querySelector('[data-testid="detail-title"]');
        if (title && !title.readOnly) { e.preventDefault(); title.focus(); title.select(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [t, navList, onOpenTask]);

  if (!t) return null;

  const base = `/orgs/${currentOrg.org_id}/tasks/${t.task_id}`;
  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const projectMap = projectMapOf(projects, allTasks);
  const project = projectMap[t.project_id];
  const inMain = projects.some((p) => p.project_id === t.project_id); // else only an extra project is open to the user
  const sprint = sprints.find((s) => s.sprint_id === t.sprint_id);
  const creator = memberMap[t.created_by];
  const sprintMap = Object.fromEntries(sprints.map((s) => [s.sprint_id, s]));
  const statusMap = Object.fromEntries(unionStatuses(Object.values(projectMap)).map((x) => [x.key, x]));
  const customFields = project?.custom_fields || [];
  const customValues = t.custom_values || {};
  // Send all values so the optimistic copy keeps the other fields.
  const setCustom = (id, v) => save({ custom_values: { ...customValues, [id]: v === "" ? null : v } });
  const allTags = [...new Set(allTasks.flatMap((x) => x.tags || []))];
  const taskMap = Object.fromEntries(allTasks.map((x) => [x.task_id, x]));
  const waitingOn = (t.blocked_by || []).map((id) => taskMap[id]).filter(Boolean);
  const blocking = allTasks.filter((x) => (x.blocked_by || []).includes(t.task_id));
  const blockers = blockersOf(t, taskMap);
  const clashes = scheduleClashesOf(t, taskMap);
  const linkable = (exclude) => allTasks
    .filter((x) => x.task_id !== t.task_id && !exclude.some((e) => e.task_id === x.task_id))
    .map((x) => ({ value: x.task_id, label: x.title }));
  const watching = (t.watcher_ids || []).includes(user?.user_id);
  const navIndex = navList.findIndex((x) => x.task_id === t.task_id);
  const prevTask = navIndex > 0 ? navList[navIndex - 1] : null;
  const nextTask = navIndex >= 0 && navIndex < navList.length - 1 ? navList[navIndex + 1] : null;
  const parent = allTasks.find((x) => x.task_id === t.parent_id);
  const subtasks = allTasks.filter((x) => x.parent_id === t.task_id);
  const checklist = t.checklist || [];

  // Save one or more fields: show the change at once, then send it after earlier saves.
  const save = (fields) => {
    setT((cur) => ({ ...cur, ...fields }));
    pending.current += 1;
    queue.current = queue.current
      .then(() => api.patch(base, fields))
      .then(({ data }) => { if (pending.current === 1) setT(data); if (data.timer_stopped) loadEntries(); })
      .catch((e) => toast.error(formatApiErrorDetail(e.response?.data?.detail)))
      .finally(() => {
        pending.current -= 1;
        if (pending.current === 0) { onChanged?.(); loadActivity(); }
      });
  };
  const saveText = (key, value) => {
    const v = key === "title" ? value.trim() : value;
    if (key === "title" && !v) { setT({ ...t, title: task.title }); return; }
    if (v !== task[key]) save({ [key]: v });
  };

  const startTimer = async () => {
    const { data } = await api.post(`/orgs/${currentOrg.org_id}/timer/start`, { task_id: t.task_id });
    window.dispatchEvent(new Event("timer-changed"));
    toast.success(timerSwitchedMessage(data));
    onChanged?.(); // the task may have moved to In Progress
  };
  const copyLink = async () => {
    const url = `${window.location.origin}/tasks/${t.task_id}`;
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  };
  const del = async () => {
    const msg = subtasks.length ? `Delete this task and its ${subtasks.length} subtask(s)?` : "Delete this task?";
    if (!window.confirm(msg)) return;
    await api.delete(base);
    onClose?.();
    onChanged?.();
  };
  const toggleWatch = async () => {
    const { data } = await (watching ? api.delete(`${base}/watch`) : api.post(`${base}/watch`));
    setT(data);
    onChanged?.();
  };
  const duplicate = async () => {
    const { data } = await api.post(`${base}/duplicate`);
    toast.success("Task duplicated");
    onChanged?.();
    onOpenTask?.(data);
  };
  const saveTemplate = async () => {
    const name = window.prompt("Template name", t.title);
    if (!name?.trim()) return;
    await api.post(`/orgs/${currentOrg.org_id}/task-templates`, { task_id: t.task_id, name: name.trim() });
    toast.success("Saved as template");
  };
  const logTime = async (e) => {
    e.preventDefault();
    const minutes = parseDuration(log.duration);
    if (!minutes || minutes > 1440) { toast.error("Enter a time like 45m, 1h 30m or 1.5h (up to 24h)"); return; }
    await api.post(`/orgs/${currentOrg.org_id}/time-entries`, { task_id: t.task_id, minutes, note: log.note, date: log.date || todayISO() });
    setLog({ duration: "", note: "", date: todayISO() });
    setT({ ...t, logged_minutes: (t.logged_minutes || 0) + minutes });
    loadEntries();
    onChanged?.();
  };
  const canChangeEntry = (e) => canEdit && (e.user_id === user?.user_id || ["owner", "admin"].includes(currentOrg?.role));
  const saveEntry = async (e) => {
    e.preventDefault();
    const minutes = parseDuration(editing.duration);
    if (!minutes || minutes > 1440) { toast.error("Enter a time like 45m, 1h 30m or 1.5h (up to 24h)"); return; }
    const old = entries.find((x) => x.entry_id === editing.entry_id);
    await api.patch(`/orgs/${currentOrg.org_id}/time-entries/${editing.entry_id}`, { minutes, note: editing.note, date: editing.date });
    setT({ ...t, logged_minutes: (t.logged_minutes || 0) + minutes - old.minutes });
    setEditing(null);
    loadEntries();
    onChanged?.();
  };
  const deleteEntry = async (entry) => {
    if (!window.confirm(`Delete ${fmtMin(entry.minutes)} logged on ${entry.date}?`)) return;
    await api.delete(`/orgs/${currentOrg.org_id}/time-entries/${entry.entry_id}`);
    setT({ ...t, logged_minutes: Math.max(0, (t.logged_minutes || 0) - entry.minutes) });
    loadEntries();
    onChanged?.();
  };

  const addItem = (e) => {
    e.preventDefault();
    const text = newItem.trim();
    if (!text) return;
    save({ checklist: [...checklist, { id: Math.random().toString(36).slice(2, 10), text, done: false }] });
    setNewItem("");
  };
  const toggleItem = (id) => save({ checklist: checklist.map((i) => (i.id === id ? { ...i, done: !i.done } : i)) });
  const removeItem = (id) => save({ checklist: checklist.filter((i) => i.id !== id) });

  const addSubtask = async (e) => {
    e.preventDefault();
    const title = newSubtask.trim();
    if (!title) return;
    await api.post(`/orgs/${currentOrg.org_id}/tasks`, {
      title, project_id: t.project_id, sprint_id: t.sprint_id || null, parent_id: t.task_id,
    });
    setNewSubtask("");
    onChanged?.();
    loadActivity();
  };
  // Dependencies: "waiting on" is stored on this task, "blocking" on the other one.
  const addDependency = async (waitingTaskId, dependsOn) => {
    try {
      await api.post(`/orgs/${currentOrg.org_id}/tasks/${waitingTaskId}/dependencies`, { depends_on: dependsOn });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Could not add the dependency");
    }
    onChanged?.();
    loadActivity();
  };
  const removeDependency = async (waitingTaskId, dependsOn) => {
    await api.delete(`/orgs/${currentOrg.org_id}/tasks/${waitingTaskId}/dependencies/${dependsOn}`);
    onChanged?.();
    loadActivity();
  };

  const toggleSubtask = async (st) => {
    const to = firstStatus(project, isDone(st) ? "todo" : "done");
    try {
      await api.patch(`/orgs/${currentOrg.org_id}/tasks/${st.task_id}`, { status: to.key });
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    }
    onChanged?.();
  };

  const logged = t.logged_minutes || 0;
  const estimateMin = (t.estimate_hours || 0) * 60;
  const sprintOptions = [
    { value: "", label: "Backlog" },
    ...sprints.filter((s) => s.project_id === t.project_id).map((s) => ({ value: s.sprint_id, label: s.name })),
  ];
  const projectOptions = (inMain || !project ? projects : [project, ...projects]).map((p) => ({ value: p.project_id, label: p.name }));

  return (
    <div className="flex flex-col h-full min-h-0">
        {/* Header */}
        <div className={`flex items-center gap-1 border-b border-slate-200 px-5 py-3 ${variant === "panel" ? "pr-12" : ""}`}>
          {variant === "page" && (
            <IconAction label="Back to tasks" onClick={() => navigate("/tasks")} data-testid="detail-back"><ArrowLeft size={16} /></IconAction>
          )}
          <div className="min-w-0 flex-1 text-xs text-slate-500 truncate ml-1">
            <span className="font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mr-1.5" data-testid="detail-key">{taskKey(t, projectMap) || project?.key || "—"}</span>
            {project?.name} <span className="mx-1">›</span> {sprint?.name || "Backlog"}
            {parent && (
              <>
                <span className="mx-1">›</span>
                <button type="button" onClick={() => onOpenTask?.(parent)} className="hover:text-indigo-600 hover:underline" data-testid="detail-parent-link">{parent.title}</button>
              </>
            )}
          </div>
          {navList.length > 1 && navIndex >= 0 && (
            <>
              <IconAction label="Previous task" disabled={!prevTask} onClick={() => onOpenTask?.(prevTask)} data-testid="detail-prev"><CaretUp size={16} /></IconAction>
              <IconAction label="Next task" disabled={!nextTask} onClick={() => onOpenTask?.(nextTask)} data-testid="detail-next"><CaretDown size={16} /></IconAction>
            </>
          )}
          <IconAction label={watching ? "Stop watching" : "Watch task"} onClick={toggleWatch} className={watching ? "text-indigo-600" : ""} data-testid="detail-watch">
            {watching ? <Eye size={16} weight="fill" /> : <Eye size={16} />}
          </IconAction>
          {canEdit && <IconAction label="Start timer" onClick={startTimer} data-testid="detail-start-timer"><Play size={16} /></IconAction>}
          {variant === "panel" && (
            <IconAction label="Open full page" onClick={() => navigate(`/tasks/${t.task_id}`)} data-testid="detail-full-page"><ArrowsOut size={16} /></IconAction>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="More actions" data-testid="detail-more"><DotsThree size={18} weight="bold" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={copyLink}><LinkSimple size={15} className="mr-2" /> Copy link</DropdownMenuItem>
              {canEdit && <DropdownMenuItem onSelect={duplicate} data-testid="detail-duplicate"><Copy size={15} className="mr-2" /> Duplicate</DropdownMenuItem>}
              {canEdit && <DropdownMenuItem onSelect={saveTemplate} data-testid="detail-save-template"><BookmarkSimple size={15} className="mr-2" /> Save as template</DropdownMenuItem>}
              {canEdit && inMain && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={del} className="text-red-600 focus:text-red-700" data-testid="detail-delete"><Trash size={15} className="mr-2" /> Delete task</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className={`flex-1 overflow-y-auto px-5 py-5 space-y-6 ${variant === "page" ? "w-full max-w-3xl mx-auto md:px-8" : ""}`}>
          {/* Title & description */}
          <div>
            <Textarea
              value={t.title} rows={1} readOnly={!canEdit}
              onChange={(e) => setT({ ...t, title: e.target.value })}
              onBlur={(e) => canEdit && saveText("title", e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
              className="text-xl md:text-xl font-semibold text-slate-900 border-transparent shadow-none px-2 -mx-2 resize-none min-h-0 hover:border-slate-200 focus-visible:border-slate-300"
              data-testid="detail-title"
            />
          </div>

          {blockers.length > 0 && !isDone(t) && (
            <div className="flex items-start gap-2 rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900" data-testid="detail-blocked">
              <Lock size={16} className="mt-0.5 shrink-0" />
              <span>Blocked: waiting on {blockers.map((b) => `“${b.title}”`).join(", ")}.</span>
            </div>
          )}

          <div className="space-y-1">
            <fieldset disabled={!canEdit} className="space-y-1 min-w-0">
              <Field label="Status">
                <Combobox value={t.status} onValueChange={(v) => save({ status: v })} className="h-9" data-testid="detail-status"
                  options={statusesOf(project).map((x) => ({ value: x.key, label: x.label,
                    render: <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: x.color }} />{x.label}</span> }))} />
              </Field>
              <Field label="Assignees">
                <PeoplePicker value={assigneesOf(t)} onChange={(ids) => save({ assignee_ids: ids })} members={members} placeholder="Unassigned" data-testid="detail-assignees" />
              </Field>
              <Field label="Priority">
                <Combobox value={t.priority} onValueChange={(v) => save({ priority: v })} options={PRIORITY} className="h-9" />
              </Field>
              <Field label="Type">
                <Combobox value={t.type || "task"} onValueChange={(v) => save({ type: v })} options={TYPE} className="h-9" />
              </Field>
              <Field label="Tags">
                <TagPicker value={t.tags || []} onChange={(tags) => save({ tags })} allTags={allTags} />
              </Field>
              <Field label="Project">
                <Combobox value={t.project_id} onValueChange={(v) => v !== t.project_id && save({ project_id: v, sprint_id: null, extra_project_ids: extraProjectsOf(t).filter((id) => id !== v) })}
                  options={projectOptions} disabled={Boolean(t.parent_id) || !inMain} className="h-9" data-testid="detail-project" />
              </Field>
              <Field label="Also in">
                <ProjectPicker value={extraProjectsOf(t)} onChange={(ids) => save({ extra_project_ids: ids })} disabled={Boolean(t.parent_id)}
                  projects={projects.filter((p) => p.project_id !== t.project_id)} data-testid="detail-extra-projects" />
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
                {clashes.length > 0 && (
                  <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" data-testid="schedule-clash">
                    {clashes.map((d) => (
                      <div key={d.task_id} className="flex items-start gap-1.5">
                        <WarningCircle size={14} weight="fill" className="mt-px shrink-0" />
                        <span>Starts before <b>{d.title}</b> is due ({d.due_date})</span>
                      </div>
                    ))}
                    {canEdit && (
                      <Button type="button" size="sm" variant="outline" className="mt-2 h-7 text-xs" onClick={() => save(shiftAfter(t, clashes))} data-testid="shift-dates">
                        Shift dates
                      </Button>
                    )}
                  </div>
                )}
              </Field>
              <Field label="Estimate">
                <Input type="number" step="0.5" min="0" value={t.estimate_hours ?? 0} className="h-9 w-28"
                  onChange={(e) => setT({ ...t, estimate_hours: e.target.value })}
                  onBlur={(e) => { const v = parseFloat(e.target.value) || 0; if (v !== task.estimate_hours) save({ estimate_hours: v }); }}
                  aria-label="Estimate in hours" />
              </Field>
              <Field label="Sprint points">
                <Combobox value={t.points == null ? "" : String(t.points)} onValueChange={(v) => save({ points: v === "" ? null : Number(v) })}
                  options={[{ value: "", label: "None" }, ...[0, 1, 2, 3, 5, 8, 13, 21].map((n) => ({ value: String(n), label: `${n} pts` }))]}
                  className="h-9 w-28" data-testid="detail-points" />
              </Field>
              {customFields.map((f) => (
                <Field key={f.id} label={f.name}>
                  {f.type === "select" ? (
                    <Combobox value={customValues[f.id] ?? ""} onValueChange={(v) => setCustom(f.id, v)} className="h-9"
                      options={[{ value: "", label: "—" }, ...f.options.map((o) => ({ value: o, label: o }))]} data-testid={`detail-cf-${f.id}`} />
                  ) : f.type === "checkbox" ? (
                    <Checkbox checked={Boolean(customValues[f.id])} onCheckedChange={(v) => setCustom(f.id, Boolean(v))} aria-label={f.name} data-testid={`detail-cf-${f.id}`} />
                  ) : (
                    <CustomInput field={f} value={customValues[f.id]} onSave={(v) => setCustom(f.id, v)} />
                  )}
                </Field>
              ))}
              <Field label="Watchers">
                <PeoplePicker value={t.watcher_ids || []} onChange={(ids) => save({ watcher_ids: ids })} members={members} placeholder="No watchers" data-testid="detail-watchers" />
              </Field>
            </fieldset>
            {linkedDocs.length > 0 && (
              <Field label="Docs">
                <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm" data-testid="detail-docs">
                  {linkedDocs.map((d) => <a key={d.doc_id} href={`/docs/${d.doc_id}`} onClick={(e) => { e.preventDefault(); navigate(`/docs/${d.doc_id}`); }} className="text-indigo-600 hover:underline">{d.title}</a>)}
                </span>
              </Field>
            )}
            {t.recurring_id && t.repeat && t.repeat !== "none" && (
              <Field label="Repeats">
                <span className="text-sm text-slate-700 inline-flex items-center gap-1.5"><ArrowsClockwise size={14} /> {cap(t.repeat)}</span>
              </Field>
            )}
          </div>

          {/* Description */}
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Description</h3>
            <RichTextEditor value={t.description || ""} editable={canEdit}
              placeholder={canEdit ? "Add a description…" : "No description"}
              onSave={(html) => save({ description: html })} />
          </section>

          <TaskAttachments taskId={t.task_id} members={members} canEdit={canEdit} onChanged={loadActivity} />
          <TaskDevLinks orgId={currentOrg.org_id} taskId={t.task_id} />

          {/* Dependencies */}
          <section data-testid="detail-dependencies">
            <h3 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5"><LinkBreak size={16} /> Dependencies</h3>
            {[
              { key: "waiting", label: "Waiting on", list: waitingOn, add: (id) => addDependency(t.task_id, id), remove: (x) => removeDependency(t.task_id, x.task_id) },
              { key: "blocking", label: "Blocking", list: blocking, add: (id) => addDependency(id, t.task_id), remove: (x) => removeDependency(x.task_id, t.task_id) },
            ].map((g) => (
              <div key={g.key} className="grid grid-cols-[110px_1fr] gap-3 py-1">
                <span className="text-sm text-slate-500 pt-1.5">{g.label}</span>
                <div className="space-y-1 min-w-0">
                  {g.list.map((x) => (
                    <div key={x.task_id} className="group flex items-center gap-2 text-sm">
                      <span className={`h-2 w-2 rounded-full shrink-0 ${isDone(x) ? "bg-emerald-500" : "bg-amber-500"}`} title={statusMeta(x, projectMap).label} />
                      <button type="button" onClick={() => onOpenTask?.(x)} className={`truncate text-left hover:text-indigo-600 hover:underline ${isDone(x) ? "text-slate-400 line-through" : "text-slate-800"}`}>{x.title}</button>
                      {g.key === "blocking" && scheduleClashesOf(x, { ...taskMap, [t.task_id]: t }).some((d) => d.task_id === t.task_id) && (
                        <span className="shrink-0 text-xs text-red-600" data-testid={`blocking-clash-${x.task_id}`}>starts before this is due</span>
                      )}
                      {canEdit && (
                        <button type="button" onClick={() => g.remove(x)} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600" aria-label={`Remove ${x.title}`}><X size={14} /></button>
                      )}
                    </div>
                  ))}
                  {canEdit && (
                    <Combobox value="" onValueChange={(id) => id && g.add(id)} options={linkable(g.list)}
                      placeholder="+ Add task" className="h-8 text-slate-500 border-dashed" data-testid={`detail-add-${g.key}`} />
                  )}
                  {!canEdit && g.list.length === 0 && <span className="text-sm text-slate-400 pt-1.5 block">None</span>}
                </div>
              </div>
            ))}
          </section>

          {/* Subtasks (one level deep) */}
          {!t.parent_id && (
            <section data-testid="detail-subtasks">
              <h3 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                <TreeStructure size={16} /> Subtasks
                {subtasks.length > 0 && <span className="font-normal text-slate-500">{subtasks.filter(isDone).length}/{subtasks.length}</span>}
              </h3>
              {subtasks.length > 0 && (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md mb-2">
                  {subtasks.map((st) => {
                    const a = memberMap[assigneesOf(st)[0]];
                    return (
                      <li key={st.task_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <Checkbox checked={isDone(st)} disabled={!canEdit} onCheckedChange={() => toggleSubtask(st)} aria-label={`Mark ${st.title} done`} />
                        <button type="button" onClick={() => onOpenTask?.(st)} className={`flex-1 text-left truncate hover:text-indigo-600 hover:underline ${isDone(st) ? "line-through text-slate-400" : "text-slate-800"}`}>{st.title}</button>
                        <span className="text-xs text-slate-500 shrink-0">{statusMeta(st, projectMap).label}</span>
                        {a && <Avatar className="h-6 w-6"><AvatarImage src={a.picture} /><AvatarFallback className="text-[10px] bg-indigo-100 text-indigo-700">{initials(a)}</AvatarFallback></Avatar>}
                      </li>
                    );
                  })}
                </ul>
              )}
              {canEdit && (
                <form onSubmit={addSubtask} className="flex gap-2">
                  <Input placeholder="Add a subtask…" value={newSubtask} onChange={(e) => setNewSubtask(e.target.value)} className="h-9" aria-label="New subtask" data-testid="detail-subtask-input" />
                  <Button type="submit" variant="outline" className="h-9">Add</Button>
                </form>
              )}
            </section>
          )}

          {/* Checklist */}
          <section data-testid="detail-checklist">
            <h3 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
              <ListChecks size={16} /> Checklist
              {checklist.length > 0 && <span className="font-normal text-slate-500">{checklist.filter((i) => i.done).length}/{checklist.length}</span>}
            </h3>
            {checklist.length > 0 && (
              <>
                <Progress value={(checklist.filter((i) => i.done).length / checklist.length) * 100} className="h-1.5 mb-2" />
                <ul className="space-y-1 mb-2">
                  {checklist.map((i) => (
                    <li key={i.id} className="group flex items-center gap-3 px-1 py-1 text-sm rounded hover:bg-slate-50">
                      <Checkbox checked={i.done} disabled={!canEdit} onCheckedChange={() => toggleItem(i.id)} aria-label={i.text} />
                      <span className={`flex-1 ${i.done ? "line-through text-slate-400" : "text-slate-800"}`}>{i.text}</span>
                      {canEdit && (
                        <button type="button" onClick={() => removeItem(i.id)} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600" aria-label={`Remove ${i.text}`}>
                          <X size={14} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {canEdit && (
              <form onSubmit={addItem} className="flex gap-2">
                <Input placeholder="Add an item…" value={newItem} onChange={(e) => setNewItem(e.target.value)} className="h-9" aria-label="New checklist item" data-testid="detail-checklist-input" />
                <Button type="submit" variant="outline" className="h-9">Add</Button>
              </form>
            )}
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
              <form onSubmit={logTime} className="flex flex-wrap gap-2 mt-3">
                <Input placeholder="1h 30m" value={log.duration} onChange={(e) => setLog({ ...log, duration: e.target.value })} className="h-9 w-24" aria-label="Time spent, e.g. 1h 30m" data-testid="detail-log-minutes" />
                <Input type="date" value={log.date} max={todayISO()} onChange={(e) => setLog({ ...log, date: e.target.value })} className="h-9 w-36" aria-label="Date" data-testid="detail-log-date" />
                <Input placeholder="Note (optional)" value={log.note} onChange={(e) => setLog({ ...log, note: e.target.value })} className="h-9 flex-1 min-w-32" aria-label="Note" />
                <Button type="submit" variant="outline" className="h-9" data-testid="detail-log-btn">Log time</Button>
              </form>
            )}
            {entries.length > 0 && (
              <ul className="mt-3 divide-y divide-slate-100 border border-slate-200 rounded-md max-h-56 overflow-y-auto" data-testid="detail-entries">
                {entries.map((e) => {
                  const m = memberMap[e.user_id];
                  if (editing?.entry_id === e.entry_id) {
                    return (
                      <li key={e.entry_id} className="px-3 py-2">
                        <form onSubmit={saveEntry} className="flex flex-wrap gap-2" data-testid="entry-edit-form">
                          <Input value={editing.duration} onChange={(ev) => setEditing({ ...editing, duration: ev.target.value })} className="h-8 w-24" aria-label="Time spent" autoFocus />
                          <Input type="date" value={editing.date} onChange={(ev) => setEditing({ ...editing, date: ev.target.value })} className="h-8 w-36" aria-label="Date" />
                          <Input value={editing.note} onChange={(ev) => setEditing({ ...editing, note: ev.target.value })} placeholder="Note" className="h-8 flex-1 min-w-28" aria-label="Note" />
                          <Button type="submit" size="sm" className="h-8">Save</Button>
                          <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setEditing(null)}>Cancel</Button>
                        </form>
                      </li>
                    );
                  }
                  return (
                    <li key={e.entry_id} className="group flex items-center gap-3 px-3 py-2 text-sm">
                      <Avatar className="h-6 w-6"><AvatarImage src={m?.picture} /><AvatarFallback className="text-[10px] bg-indigo-100 text-indigo-700">{initials(m)}</AvatarFallback></Avatar>
                      <span className="text-slate-700 truncate flex-1">{m?.name || m?.email || "Unknown"}{e.note ? <span className="text-slate-500"> · {e.note}</span> : null}</span>
                      {e.needs_review && (
                        <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800" data-testid={`entry-review-${e.entry_id}`}
                          title="This timer stopped on its own at the 6-hour limit. Edit the time, or save it unchanged if it is right.">Check time</span>
                      )}
                      <span className="text-slate-500 shrink-0">{e.date}</span>
                      <span className="font-medium text-slate-900 w-16 text-right shrink-0">{fmtMin(e.minutes)}</span>
                      {canChangeEntry(e) && (
                        <span className="flex shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                          <IconAction label="Edit time" onClick={() => setEditing({ entry_id: e.entry_id, duration: fmtMin(e.minutes), note: e.note || "", date: e.date })} data-testid={`entry-edit-${e.entry_id}`}><PencilSimple size={14} /></IconAction>
                          <IconAction label="Delete time" className="hover:text-red-600" onClick={() => deleteEntry(e)} data-testid={`entry-delete-${e.entry_id}`}><Trash size={14} /></IconAction>
                        </span>
                      )}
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
            {isDone(t) && t.completed_at && <p>Completed {fmtDate(t.completed_at)}</p>}
          </section>

          {/* Activity */}
          {activity.length > 0 && (
            <section data-testid="detail-activity">
              <h3 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5"><ClockCounterClockwise size={16} /> Activity</h3>
              {activity.length > 6 && !showAllActivity && (
                <button type="button" onClick={() => setShowAllActivity(true)} className="text-xs text-indigo-600 hover:underline mb-2">
                  Show {activity.length - 6} earlier
                </button>
              )}
              <ul className="space-y-1.5">
                {(showAllActivity ? activity : activity.slice(-6)).map((a) => {
                  const m = memberMap[a.user_id];
                  return (
                    <li key={a.activity_id} className="text-xs text-slate-600 flex gap-2">
                      <span className="flex-1"><span className="font-medium text-slate-800">{m?.name || m?.email || a.actor_name || "Someone"}</span> {describeActivity(a, { memberMap, sprintMap, projectMap, statusMap })}</span>
                      <span className="text-slate-400 shrink-0">{fmtDate(a.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Comments */}
          <section>
            <TaskComments taskId={t.task_id} members={members} />
          </section>
        </div>
    </div>
  );
}

export default function TaskDetailPanel({ task, open, onOpenChange, ...props }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl p-0 flex flex-col gap-0" data-testid="task-detail-panel">
        <SheetTitle className="sr-only">{task?.title || "Task"}</SheetTitle>
        <SheetDescription className="sr-only">Task details</SheetDescription>
        {task && <TaskDetail key={task.task_id} task={task} onClose={() => onOpenChange(false)} {...props} />}
      </SheetContent>
    </Sheet>
  );
}

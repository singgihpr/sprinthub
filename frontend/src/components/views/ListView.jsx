import React, { useRef, useState } from "react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Badge } from "@/components/ui/badge";
import IconAction from "@/components/IconAction";
import { Play, Trash, CaretDown, CaretRight, FolderOpen, Eye, Plus, Lock, WarningCircle, X } from "@phosphor-icons/react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import PeoplePicker, { AvatarStack } from "@/components/PeoplePicker";
import { Tag } from "@/components/TagPicker";
import { TitleCell, MenuCell, DateCell, SaveOnClose, cellButton } from "@/components/InlineCells";
import BulkBar from "@/components/BulkBar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { timerSwitchedMessage, assigneesOf, extraProjectsOf, inProject, projectMapOf, blockersOf, scheduleClashesOf, isDone, statusMeta, statusInProject, statusesOf, unionStatuses, listOrder, textOn, cap } from "@/lib/tasks";

const PRIO = {
  urgent: "bg-red-100 text-red-700",
  high: "bg-orange-100 text-orange-700",
  medium: "bg-slate-100 text-slate-600",
  low: "bg-slate-50 text-slate-500",
};
const PrioBadge = ({ value }) => <Badge variant="outline" className={`${PRIO[value]} border-0 font-normal capitalize`}>{value}</Badge>;
const PRIO_OPTIONS = Object.keys(PRIO).map((v) => ({ value: v, label: cap(v), render: <PrioBadge value={v} /> }));
const Dot = ({ color }) => <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;
const StatusBadge = ({ status }) => (
  <Badge variant="outline" className="font-normal gap-1.5 whitespace-nowrap bg-card"><Dot color={status.color} />{status.label}</Badge>
);
const statusOptions = (project) => statusesOf(project).map((s) => ({ value: s.key, label: s.label, render: <><Dot color={s.color} />{s.label}</> }));
const ProjectBadge = ({ project }) => <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">{project?.key || "—"}</span>;
const ExtraProjects = ({ task, projectMap }) => extraProjectsOf(task).filter((id) => projectMap[id]).map((id) => (
  <span key={id} title={`Also in ${projectMap[id].name}`} className="ml-1 text-xs font-mono px-1.5 py-0.5 rounded border border-slate-200 text-slate-500">+{projectMap[id].key}</span>
));
const projectOptions = (projects) => projects.map((p) => ({ value: p.project_id, label: p.name, render: <><Dot color={p.color} />{p.name}</> }));
const People = ({ ids, memberMap }) => (ids.length ? (
  <span className="flex items-center gap-2">
    <AvatarStack ids={ids} memberMap={memberMap} />
    <span className="text-slate-700 text-xs hidden sm:inline truncate max-w-[9rem]">
      {ids.length === 1 ? (memberMap[ids[0]]?.name || memberMap[ids[0]]?.email) : `${ids.length} people`}
    </span>
  </span>
) : <span className="text-slate-400 text-xs">Unassigned</span>);

// "+ Add task" under a section: a row with the same columns as the tasks above it. Enter or Save creates
// the task; the choices stay for the next one. newTask(status, projectId) gives the defaults from the filters.
function QuickAddRow({ id, status, projectId, newTask, projects, members, memberMap, showProjectCol, colCount, onCreated }) {
  const { currentOrg } = useOrg();
  const [draft, setDraft] = useState(null); // null = closed
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const set = (fields) => setDraft((d) => ({ ...d, ...fields }));

  const start = () => {
    const has = (p) => statusesOf(p).some((s) => s.key === status);
    let fields = newTask(status, projectId);
    if (!fields) { toast.error("Create a project first"); return; }
    // The last used project may not have this section's status: take one that does.
    // Inside a chosen project, stay in it and start from the matching status instead.
    const other = !projectId && !has(fields.project) && projects.find(has);
    if (other) fields = newTask(status, other.project_id);
    setDraft({ title: "", project_id: fields.project.project_id, status: statusInProject(fields.project, { status }).key,
      priority: "medium", assignee_ids: fields.assignee_ids, due_date: null });
  };

  const submit = async () => {
    input.current?.focus();
    const title = draft.title.trim();
    if (!title || busy) return;
    setBusy(true);
    try {
      const { sprint_id, tags } = newTask(draft.status, draft.project_id); // the sprint filter only fits its own project
      await api.post(`/orgs/${currentOrg.org_id}/tasks`, { ...draft, title, sprint_id, tags });
      localStorage.setItem("quick_add_project", draft.project_id);
      set({ title: "" });
      onCreated();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setBusy(false);
    }
  };

  if (!draft) {
    return (
      <tr className="border-t border-slate-100">
        <td colSpan={colCount} className="px-4 py-1.5">
          <button type="button" onClick={start} data-testid={`quick-add-${id}`} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-indigo-600">
            <Plus size={14} /> Add task
          </button>
        </td>
      </tr>
    );
  }
  const project = projects.find((p) => p.project_id === draft.project_id);
  const current = statusInProject(project, draft);
  return (
    <tr className="border-t border-slate-100" data-testid={`quick-add-row-${id}`}>
      <td className="px-4 py-1.5">
        <input ref={input} autoFocus value={draft.title} onChange={(e) => set({ title: e.target.value })} readOnly={busy}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") { e.preventDefault(); submit(); }
            if (e.key === "Escape") setDraft(null);
          }}
          placeholder="Task title, then Enter" aria-label="New task title" data-testid={`quick-add-input-${id}`}
          className="w-full min-w-40 max-w-md rounded-md border border-indigo-300 bg-card px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-200" />
      </td>
      {showProjectCol && (
        <td className="px-4 py-1.5 hidden lg:table-cell">
          <MenuCell label={`Project: ${project?.name}`} value={draft.project_id} options={projectOptions(projects)} data-testid={`quick-add-project-${id}`}
            onSave={(v) => set({ project_id: v, status: statusInProject(projects.find((p) => p.project_id === v), { status: current.key, status_category: current.category }).key })}>
            <ProjectBadge project={project} />
          </MenuCell>
        </td>
      )}
      <td className="px-4 py-1.5">
        <MenuCell label={`Status: ${current.label}`} value={draft.status} options={statusOptions(project)} onSave={(v) => set({ status: v })} data-testid={`quick-add-status-${id}`}>
          <StatusBadge status={current} />
        </MenuCell>
      </td>
      <td className="px-4 py-1.5 hidden md:table-cell">
        <MenuCell label={`Priority: ${draft.priority}`} value={draft.priority} options={PRIO_OPTIONS} onSave={(v) => set({ priority: v })} data-testid={`quick-add-priority-${id}`}>
          <PrioBadge value={draft.priority} />
        </MenuCell>
      </td>
      <td className="px-4 py-1.5">
        <PeoplePicker value={draft.assignee_ids} onChange={(ids) => set({ assignee_ids: ids })} members={members} className={cellButton} aria-label="Assignees" data-testid={`quick-add-assignees-${id}`}>
          <People ids={draft.assignee_ids} memberMap={memberMap} />
        </PeoplePicker>
      </td>
      <td className="px-4 py-1.5 text-slate-600 text-xs hidden md:table-cell">
        <DateCell label={`Due date: ${draft.due_date || "none"}`} value={draft.due_date} onSave={(v) => set({ due_date: v })} data-testid={`quick-add-due-${id}`} />
      </td>
      <td className="hidden lg:table-cell" />
      <td className="px-2 sm:px-4 py-1.5 sticky right-0 bg-card">
        <div className="flex items-center justify-end gap-1">
          <Button type="button" size="sm" className="h-7 px-2.5 text-xs" disabled={busy || !draft.title.trim()} onClick={submit} data-testid={`quick-add-save-${id}`}>Save</Button>
          <IconAction label="Cancel" onClick={() => setDraft(null)} data-testid={`quick-add-cancel-${id}`}><X size={14} /></IconAction>
        </div>
      </td>
    </tr>
  );
}

export default function ListView({ tasks, allTasks = tasks, projects, members, sprints = [], onEdit, reload, groupBy = "none", projectFilter = "all", statusFilter = "all", tagFilter = [], newTask, saveTask }) {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const projectMap = projectMapOf(projects, allTasks);
  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const [collapsed, setCollapsed] = useState({});
  const [closedParents, setClosedParents] = useState(() => new Set()); // parents whose subtasks are folded (open by default)
  const toggleParent = (id) => setClosedParents((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const [picked, setPicked] = useState(() => new Set()); // tasks ticked for bulk edit
  const selected = tasks.filter((t) => picked.has(t.task_id)); // only what is still shown
  const toggle = (ids, on) => setPicked((prev) => {
    const next = new Set(prev);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });
  const taskMap = Object.fromEntries(allTasks.map((t) => [t.task_id, t]));
  const subtasksOf = (id) => allTasks.filter((t) => t.parent_id === id);
  const statuses = listOrder(unionStatuses(Object.values(projectMap)));
  const statusByKey = Object.fromEntries(statuses.map((x) => [x.key, x]));

  const startTimer = async (task) => {
    const { data } = await api.post(`/orgs/${currentOrg.org_id}/timer/start`, { task_id: task.task_id });
    window.dispatchEvent(new Event("timer-changed"));
    toast.success(timerSwitchedMessage(data));
    reload(); // the task may have moved to In Progress
  };
  const del = async (task) => {
    if (!window.confirm("Delete this task?")) return;
    await api.delete(`/orgs/${currentOrg.org_id}/tasks/${task.task_id}`);
    reload();
  };

  // A subtask sits under its parent when the parent is shown too; otherwise it stays a row of its own.
  const renderRow = (t, showProjectCol = true, children = [], depth = 0) => {
    const open = !closedParents.has(t.task_id);
    return (
      <React.Fragment key={t.task_id}>
        {renderOne(t, showProjectCol, children, depth)}
        {open && children.map((c) => renderOne(c, showProjectCol, [], depth + 1))}
      </React.Fragment>
    );
  };

  const renderOne = (t, showProjectCol, children, depth) => {
    const status = statusMeta(t, projectMap);
    const logged = t.logged_minutes || 0;
    const inMain = projects.some((p) => p.project_id === t.project_id);
    return (
      <tr key={t.task_id} className="group border-t border-slate-100 hover:bg-slate-50" data-testid={`task-row-${t.task_id}`}>
        <td className={`relative py-3 pr-4 font-medium text-slate-900 ${depth ? "pl-12" : "pl-4"}`}>
          {children.length > 0 ? (
            <button type="button" onClick={() => toggleParent(t.task_id)} className="mr-1.5 align-middle rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label={closedParents.has(t.task_id) ? "Show subtasks" : "Hide subtasks"} aria-expanded={!closedParents.has(t.task_id)} data-testid={`toggle-subtasks-${t.task_id}`}>
              {closedParents.has(t.task_id) ? <CaretRight size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}
            </button>
          ) : depth > 0 && <span className="mr-1.5 text-slate-300" aria-hidden>↳</span>}
          {canEdit && (
            <Checkbox checked={picked.has(t.task_id)} onCheckedChange={(v) => toggle([t.task_id], v === true)}
              className="mr-3 align-middle" aria-label={`Select ${t.title}`} data-testid={`select-task-${t.task_id}`} />
          )}
          <TitleCell task={t} canEdit={canEdit} onOpen={() => onEdit(t)} onSave={(title) => saveTask(t, { title })} />
          {subtasksOf(t.task_id).length > 0 && (
            <Badge variant="secondary" className="ml-2 text-[10px] font-normal" title="Subtasks done">
              {subtasksOf(t.task_id).filter(isDone).length}/{subtasksOf(t.task_id).length} subtasks
            </Badge>
          )}
          {depth === 0 && t.parent_id && taskMap[t.parent_id] && (
            <div className="text-xs font-normal text-slate-500 mt-0.5 truncate">↳ {taskMap[t.parent_id].title}</div>
          )}
          {!isDone(t) && blockersOf(t, taskMap).length > 0 && (
            <span className="inline-flex align-middle ml-1.5 text-amber-600" title={`Waiting on ${blockersOf(t, taskMap).map((b) => b.title).join(", ")}`}>
              <Lock size={13} weight="fill" aria-label="Blocked" />
            </span>
          )}
          {scheduleClashesOf(t, taskMap).length > 0 && (
            <span className="inline-flex align-middle ml-1.5 text-red-600" data-testid={`clash-${t.task_id}`}
              title={scheduleClashesOf(t, taskMap).map((d) => `Starts before ${d.title} is due`).join(", ")}>
              <WarningCircle size={13} weight="fill" aria-label="Schedule clash" />
            </span>
          )}
          {(t.tags || []).map((tag) => <Tag key={tag} tag={tag} className="ml-1.5" />)}
          {!t.sprint_id && t.former_sprint_name && (
            <Badge variant="secondary" className="ml-2 text-[10px] font-normal" data-testid={`former-sprint-tag-${t.task_id}`}>
              from {t.former_sprint_name}
            </Badge>
          )}
        </td>
        {showProjectCol && (
          <td className="px-4 py-3 hidden lg:table-cell whitespace-nowrap">
            {/* A subtask is always in its parent's project. Only people in the main project can move the task. */}
            {canEdit && !t.parent_id && inMain ? (
              <MenuCell label={`Project: ${projectMap[t.project_id]?.name || "none"}`} value={t.project_id} options={projectOptions(projects)}
                onSave={(v) => saveTask(t, { project_id: v })} data-testid={`row-project-${t.task_id}`}>
                <ProjectBadge project={projectMap[t.project_id]} />
              </MenuCell>
            ) : <ProjectBadge project={projectMap[t.project_id]} />}
            <ExtraProjects task={t} projectMap={projectMap} />
          </td>
        )}
        <td className="px-4 py-3">
          {canEdit ? (
            <MenuCell label={`Status: ${status.label}`} value={t.status} onSave={(v) => saveTask(t, { status: v })} data-testid={`row-status-${t.task_id}`}
              options={statusOptions(projectMap[t.project_id])}>
              <StatusBadge status={status} />
            </MenuCell>
          ) : <StatusBadge status={status} />}
        </td>
        <td className="px-4 py-3 hidden md:table-cell">
          {canEdit ? (
            <MenuCell label={`Priority: ${t.priority}`} value={t.priority} options={PRIO_OPTIONS} onSave={(v) => saveTask(t, { priority: v })} data-testid={`row-priority-${t.task_id}`}>
              <PrioBadge value={t.priority} />
            </MenuCell>
          ) : <PrioBadge value={t.priority} />}
        </td>
        <td className="px-4 py-3">
          {canEdit ? (
            <SaveOnClose value={assigneesOf(t)} onSave={(ids) => saveTask(t, { assignee_ids: ids })}>
              {(picker) => (
                <PeoplePicker {...picker} members={members} className={cellButton} aria-label="Assignees" data-testid={`row-assignees-${t.task_id}`}>
                  <People ids={picker.value} memberMap={memberMap} />
                </PeoplePicker>
              )}
            </SaveOnClose>
          ) : <People ids={assigneesOf(t)} memberMap={memberMap} />}
        </td>
        <td className="px-4 py-3 text-slate-600 text-xs hidden md:table-cell">
          {canEdit ? (
            <DateCell label={`Due date: ${t.due_date || "none"}`} value={t.due_date} onSave={(v) => saveTask(t, { due_date: v })} data-testid={`row-due-${t.task_id}`} />
          ) : t.due_date || "—"}
        </td>
        <td className="px-4 py-3 text-slate-600 text-xs font-mono whitespace-nowrap hidden lg:table-cell">{Math.floor(logged / 60)}h {logged % 60}m</td>
        <td className="px-2 sm:px-4 py-3 sticky right-0 bg-card group-hover:bg-slate-50">
          <div className="flex items-center justify-end gap-1">
            {canEdit && <IconAction label="Start timer" className="hover:bg-orange-50 hover:text-orange-600" onClick={() => startTimer(t)} data-testid={`start-timer-${t.task_id}`}><Play size={14} weight="fill" /></IconAction>}
            <IconAction label="Open task" onClick={() => onEdit(t)} data-testid={`edit-task-${t.task_id}`}><Eye size={14} /></IconAction>
            {canEdit && inMain && <IconAction label="Delete task" className="hover:bg-red-50 hover:text-red-600" onClick={() => del(t)} data-testid={`delete-task-${t.task_id}`}><Trash size={14} /></IconAction>}
          </div>
        </td>
      </tr>
    );
  };

  // Called as a function, not rendered as <TaskTable>: a component made here would be a new one on
  // each render, and remounting the rows closes open menus and drops text being typed.
  const renderTable = ({ rows, showProjectCol = true, groupId = "all", projectId }) => {
    const colCount = showProjectCol ? 8 : 7;
    const shownIds = new Set(rows.map((t) => t.task_id));
    const top = rows.filter((t) => !(t.parent_id && shownIds.has(t.parent_id)));
    const childrenOf = (id) => rows.filter((t) => t.parent_id === id);
    const sections = statusFilter === "all"
      ? [...new Set([...statuses.map((x) => x.key), ...rows.map((t) => t.status)])].filter((st) => top.some((t) => t.status === st))
      : [null];
    return (
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
          <tr>
            <th className="w-full text-left px-4 py-3 font-medium">Task</th>
            {showProjectCol && <th className="text-left px-4 py-3 font-medium hidden lg:table-cell">Project</th>}
            <th className="text-left px-4 py-3 font-medium">Status</th>
            <th className="text-left px-4 py-3 font-medium hidden md:table-cell">Priority</th>
            <th className="text-left px-4 py-3 font-medium">Assignee</th>
            <th className="text-left px-4 py-3 font-medium hidden md:table-cell">Due</th>
            <th className="text-left px-4 py-3 font-medium hidden lg:table-cell">Time</th>
            <th className="text-right px-2 sm:px-4 py-3 font-medium sticky right-0 bg-slate-50">Actions</th>
          </tr>
        </thead>
        <tbody>
          {sections.map((st) => {
            const color = statusByKey[st]?.color || "#94A3B8";
            return (
            <React.Fragment key={st || "rows"}>
              {st && (
                <tr className="border-t border-slate-200" style={{ background: `${color}26` }} data-testid={`status-section-${st}`}>
                  <td colSpan={colCount} className="px-4 py-2">
                    {canEdit && (() => {
                      const ids = top.filter((t) => t.status === st).map((t) => t.task_id);
                      const all = ids.every((id) => picked.has(id));
                      return <Checkbox checked={all ? true : ids.some((id) => picked.has(id)) ? "indeterminate" : false}
                        onCheckedChange={() => toggle(ids, !all)} className="mr-3 align-middle" aria-label="Select all in this status" data-testid={`select-section-${st}`} />;
                    })()}
                    <span className="inline-flex items-center rounded px-2 py-0.5 align-middle text-xs font-semibold uppercase tracking-wider" style={{ background: color, color: textOn(color) }}>
                      {statusByKey[st]?.label || st}
                    </span>
                    <span className="ml-2 align-middle text-xs text-slate-600">{top.filter((t) => t.status === st).length}</span>
                  </td>
                </tr>
              )}
              {(st ? top.filter((t) => t.status === st) : top).map((t) => renderRow(t, showProjectCol, childrenOf(t.task_id)))}
              {newTask && (st || statusFilter !== "all") && (
                <QuickAddRow id={`list-${groupId}-${st || statusFilter}`} status={st || statusFilter} projectId={projectId} newTask={newTask}
                  projects={projects} members={members} memberMap={memberMap} showProjectCol={showProjectCol} colCount={colCount} onCreated={reload} />
              )}
            </React.Fragment>
            );
          })}
        </tbody>
      </table>
    );
  };

  if (groupBy === "none") {
    return (
      <div className="bg-card border border-slate-200 rounded-lg overflow-x-auto shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
        {tasks.length === 0 ? (
          <div className="text-center py-12 text-slate-500">No tasks. Create one to get started.</div>
        ) : (
          renderTable({ rows: tasks, projectId: projectFilter !== "all" ? projectFilter : undefined })
        )}
        {selected.length > 0 && <BulkBar tasks={selected} projects={Object.values(projectMap)} members={members} sprints={sprints} onClear={() => setPicked(new Set())} reload={reload} />}
      </div>
    );
  }

  // Grouped by project or by tag; a task with two of them shows in both groups
  let groups;
  if (groupBy === "tag") {
    const tags = tagFilter.length ? [...tagFilter].sort() : [...new Set(tasks.flatMap((t) => t.tags || []))].sort();
    groups = tags.map((tag) => ({ id: `tag-${tag}`, header: <Tag tag={tag} className="text-sm" />, rows: tasks.filter((t) => (t.tags || []).includes(tag)) }));
    groups.push({ id: "tag-none", header: <span className="font-display font-semibold text-slate-500">No tag</span>, rows: tasks.filter((t) => !(t.tags || []).length) });
  } else {
    const projectHeader = (project) => (
      <>
        <div className="w-7 h-7 rounded-md flex items-center justify-center" style={{ background: `${project.color}20`, color: project.color }}>
          <FolderOpen size={16} weight="duotone" />
        </div>
        <span className="font-display font-semibold text-slate-900">{project.name}</span>
        {project.key && project.key !== "—" && (
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">{project.key}</span>
        )}
      </>
    );
    groups = projects.filter((p) => projectFilter === "all" || p.project_id === projectFilter).map((p) => ({ id: p.project_id, header: projectHeader(p), rows: tasks.filter((t) => inProject(t, p.project_id)), project: true }));
    groups.push({ id: "__none__", header: projectHeader({ name: "No project", key: "—", color: "#94A3B8" }), rows: tasks.filter((t) => !projects.some((p) => inProject(t, p.project_id))), project: true });
  }
  groups = groups.filter((g) => g.rows.length > 0);

  if (tasks.length === 0) {
    return (
      <div className="bg-card border border-slate-200 rounded-lg p-12 text-center text-slate-500 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
        No tasks. Create one to get started.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map(({ id, header, rows, project }) => {
        const isOpen = !collapsed[id];
        return (
          <Collapsible key={id} open={isOpen} onOpenChange={(o) => setCollapsed((c) => ({ ...c, [id]: !o }))}>
            <div className="bg-card border border-slate-200 rounded-lg overflow-hidden shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
              <CollapsibleTrigger asChild>
                <button className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-50 transition-colors" data-testid={project ? `project-group-${id}` : `group-${id}`}>
                  <CaretDown size={16} className={`text-slate-400 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                  {header}
                  <Badge variant="secondary" className="ml-auto text-xs">{rows.length}</Badge>
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="border-t border-slate-100 overflow-x-auto">
                  {renderTable({ rows, showProjectCol: !project, groupId: id, projectId: project && id !== "__none__" ? id : projectFilter !== "all" ? projectFilter : undefined })}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        );
      })}
      {selected.length > 0 && <BulkBar tasks={selected} projects={Object.values(projectMap)} members={members} sprints={sprints} onClear={() => setPicked(new Set())} reload={reload} />}
    </div>
  );
}

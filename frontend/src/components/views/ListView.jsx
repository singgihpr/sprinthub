import React, { useState } from "react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Badge } from "@/components/ui/badge";
import IconAction from "@/components/IconAction";
import { Play, Trash, PencilSimple, CaretDown, CaretRight, FolderOpen, Eye, Lock, WarningCircle } from "@phosphor-icons/react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { AvatarStack } from "@/components/PeoplePicker";
import { Tag } from "@/components/TagPicker";
import QuickAdd from "@/components/QuickAdd";
import BulkBar from "@/components/BulkBar";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { timerSwitchedMessage, assigneesOf, blockersOf, scheduleClashesOf, isDone, statusMeta, unionStatuses, taskKey } from "@/lib/tasks";

const PRIO = {
  urgent: "bg-red-100 text-red-700",
  high: "bg-orange-100 text-orange-700",
  medium: "bg-slate-100 text-slate-600",
  low: "bg-slate-50 text-slate-500",
};

export default function ListView({ tasks, allTasks = tasks, projects, members, sprints = [], onEdit, reload, groupBy = "none", statusFilter = "all", tagFilter = [], newTask }) {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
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
  const statuses = unionStatuses(projects);
  const statusByKey = Object.fromEntries(statuses.map((x) => [x.key, x]));

  const startTimer = async (task) => {
    const { data } = await api.post(`/orgs/${currentOrg.org_id}/timer/start`, { task_id: task.task_id });
    window.dispatchEvent(new Event("timer-changed"));
    if (data.stopped) { toast.success(timerSwitchedMessage(data)); reload(); }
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
    const who = assigneesOf(t);
    const a = memberMap[who[0]];
    const logged = t.logged_minutes || 0;
    return (
      <tr key={t.task_id} className="group border-t border-slate-100 hover:bg-slate-50" data-testid={`task-row-${t.task_id}`}>
        <td className={`py-3 pr-4 font-medium text-slate-900 ${depth ? "pl-12" : "pl-4"}`}>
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
          {taskKey(t, projectMap) && <span className="mr-2 font-mono text-[11px] font-normal text-slate-400" data-testid={`task-key-${t.task_id}`}>{taskKey(t, projectMap)}</span>}
          <button type="button" onClick={() => onEdit(t)} className="text-left hover:text-indigo-600 hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-sm" data-testid={`open-task-${t.task_id}`}>
            {t.title}
          </button>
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
          <td className="px-4 py-3 hidden lg:table-cell">
            <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">{projectMap[t.project_id]?.key || "—"}</span>
          </td>
        )}
        <td className="px-4 py-3">
          <Badge variant="outline" className="font-normal gap-1.5 whitespace-nowrap bg-card">
            <span className="h-2 w-2 rounded-full" style={{ background: statusMeta(t, projectMap).color }} />
            {statusMeta(t, projectMap).label}
          </Badge>
        </td>
        <td className="px-4 py-3 hidden md:table-cell">
          <Badge className={`${PRIO[t.priority]} border-0 font-normal capitalize`}>{t.priority}</Badge>
        </td>
        <td className="px-4 py-3">
          {who.length ? (
            <div className="flex items-center gap-2">
              <AvatarStack ids={who} memberMap={memberMap} />
              <span className="text-slate-700 text-xs hidden sm:inline truncate max-w-[9rem]">
                {who.length === 1 ? (a?.name || a?.email) : `${who.length} people`}
              </span>
            </div>
          ) : <span className="text-slate-400 text-xs">Unassigned</span>}
        </td>
        <td className="px-4 py-3 text-slate-600 text-xs hidden md:table-cell">{t.due_date || "—"}</td>
        <td className="px-4 py-3 text-slate-600 text-xs font-mono hidden lg:table-cell">{Math.floor(logged / 60)}h {logged % 60}m</td>
        <td className="px-2 sm:px-4 py-3 sticky right-0 bg-card group-hover:bg-slate-50">
          <div className="flex items-center justify-end gap-1">
            {canEdit && <IconAction label="Start timer" className="hover:bg-orange-50 hover:text-orange-600" onClick={() => startTimer(t)} data-testid={`start-timer-${t.task_id}`}><Play size={14} weight="fill" /></IconAction>}
            <IconAction label={canEdit ? "Edit task" : "View task"} onClick={() => onEdit(t)} data-testid={`edit-task-${t.task_id}`}>{canEdit ? <PencilSimple size={14} /> : <Eye size={14} />}</IconAction>
            {canEdit && <IconAction label="Delete task" className="hover:bg-red-50 hover:text-red-600" onClick={() => del(t)} data-testid={`delete-task-${t.task_id}`}><Trash size={14} /></IconAction>}
          </div>
        </td>
      </tr>
    );
  };

  const TaskTable = ({ rows, showProjectCol = true, groupId = "all", projectId }) => {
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
            <th className="text-left px-4 py-3 font-medium">Task</th>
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
          {sections.map((st) => (
            <React.Fragment key={st || "rows"}>
              {st && (
                <tr className="border-t border-slate-200 bg-slate-50/80" data-testid={`status-section-${st}`}>
                  <td colSpan={colCount} className="px-4 py-2">
                    {canEdit && (() => {
                      const ids = top.filter((t) => t.status === st).map((t) => t.task_id);
                      const all = ids.every((id) => picked.has(id));
                      return <Checkbox checked={all ? true : ids.some((id) => picked.has(id)) ? "indeterminate" : false}
                        onCheckedChange={() => toggle(ids, !all)} className="mr-3 align-middle" aria-label="Select all in this status" data-testid={`select-section-${st}`} />;
                    })()}
                    <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
                      <span className="h-2 w-2 rounded-full" style={{ background: statusByKey[st]?.color || "#94A3B8" }} />
                      {statusByKey[st]?.label || st}
                    </span>
                    <span className="ml-2 text-xs text-slate-400">{top.filter((t) => t.status === st).length}</span>
                  </td>
                </tr>
              )}
              {(st ? top.filter((t) => t.status === st) : top).map((t) => renderRow(t, showProjectCol, childrenOf(t.task_id)))}
              {newTask && (st || statusFilter !== "all") && (
                <tr className="border-t border-slate-100">
                  <td colSpan={colCount} className="px-4 py-1.5">
                    <QuickAdd id={`list-${groupId}-${st || statusFilter}`} status={st || statusFilter} onCreated={reload}
                      newTask={(status) => newTask(status, projectId)} />
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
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
          <TaskTable rows={tasks} />
        )}
        {selected.length > 0 && <BulkBar tasks={selected} projects={projects} members={members} sprints={sprints} onClear={() => setPicked(new Set())} reload={reload} />}
      </div>
    );
  }

  // Grouped by project, or by tag (a task with two tags shows in both groups)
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
    groups = projects.map((p) => ({ id: p.project_id, header: projectHeader(p), rows: tasks.filter((t) => t.project_id === p.project_id), project: true }));
    groups.push({ id: "__none__", header: projectHeader({ name: "No project", key: "—", color: "#94A3B8" }), rows: tasks.filter((t) => !projectMap[t.project_id]), project: true });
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
                  <TaskTable rows={rows} showProjectCol={!project} groupId={id} projectId={project && id !== "__none__" ? id : undefined} />
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        );
      })}
      {selected.length > 0 && <BulkBar tasks={selected} projects={projects} members={members} sprints={sprints} onClear={() => setPicked(new Set())} reload={reload} />}
    </div>
  );
}

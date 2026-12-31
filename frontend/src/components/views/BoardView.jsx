import React, { useState } from "react";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Badge } from "@/components/ui/badge";
import { AvatarStack } from "@/components/PeoplePicker";
import { Tag } from "@/components/TagPicker";
import { toast } from "sonner";
import QuickAdd from "@/components/QuickAdd";
import { assigneesOf, extraProjectsOf, projectMapOf, statusesOf, unionStatuses, taskKey, isDone, statusMeta, initials } from "@/lib/tasks";
const PRIO = {
  urgent: "border-l-red-500",
  high: "border-l-orange-500",
  medium: "border-l-slate-300",
  low: "border-l-slate-200",
};

export default function BoardView({ tasks, allTasks = tasks, projects, members, onEdit, reload, newTask }) {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const projectMap = projectMapOf(projects, allTasks);
  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  // A subtask whose parent is on the board shows inside the parent's card, not as a card of its own.
  const onBoard = new Set(tasks.map((t) => t.task_id));
  const cards = tasks.filter((t) => !(t.parent_id && onBoard.has(t.parent_id)));
  const subtasksOf = (id) => allTasks.filter((t) => t.parent_id === id);
  const [openParents, setOpenParents] = useState(() => new Set());
  const toggleParent = (id) => setOpenParents((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  // One column per status of the projects shown.
  const shown = Object.values(projectMap).filter((p) => tasks.some((t) => t.project_id === p.project_id));
  const columns = unionStatuses(shown.length ? shown : projects);

  const move = async (task, status) => {
    if (task.status === status) return;
    if (!statusesOf(projectMap[task.project_id]).some((x) => x.key === status)) {
      toast.error(`“${projectMap[task.project_id]?.name || "This project"}” has no such status`);
      return;
    }
    try {
      await api.patch(`/orgs/${currentOrg.org_id}/tasks/${task.task_id}`, { status });
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    }
    reload();
  };

  const onDragStart = (e, task) => e.dataTransfer.setData("task_id", task.task_id);
  const onDrop = (e, status) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("task_id");
    const task = tasks.find((t) => t.task_id === id);
    if (task) move(task, status);
  };

  return (
    <div className="flex gap-4 overflow-x-auto pb-2">
      {columns.map((col) => {
        const items = cards.filter((t) => t.status === col.key);
        return (
          <div key={col.key} className="bg-slate-100/60 rounded-lg p-3 min-h-[500px] w-72 shrink-0" onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, col.key)} data-testid={`board-col-${col.key}`}>
            <div className="flex items-center justify-between mb-3 px-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full" style={{ background: col.color }} />
                <span className="text-sm font-medium text-slate-700">{col.label}</span>
                <span className="text-xs text-slate-400">{items.length}</span>
              </div>
            </div>
            <div className="space-y-2">
              {items.map((t) => {
                const who = assigneesOf(t);
                return (
                  <div
                    key={t.task_id}
                    draggable={canEdit}
                    onDragStart={(e) => onDragStart(e, t)}
                    onClick={() => onEdit(t)}
                    data-testid={`board-card-${t.task_id}`}
                    className={`bg-card rounded-lg border border-slate-200 p-3 cursor-pointer hover:shadow-md hover:-translate-y-0.5 transition-transform border-l-4 ${PRIO[t.priority]}`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{taskKey(t, projectMap) || projectMap[t.project_id]?.key || "—"}</span>
                        {extraProjectsOf(t).filter((id) => projectMap[id]).map((id) => (
                          <span key={id} title={`Also in ${projectMap[id].name}`} className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-200 text-slate-500">+{projectMap[id].key}</span>
                        ))}
                      </span>
                      <Badge variant="secondary" className="text-[10px] capitalize">{t.type}</Badge>
                    </div>
                    <div className="text-sm font-medium text-slate-900 leading-snug">{t.title}</div>
                    {t.parent_id && !onBoard.has(t.parent_id) && allTasks.find((p) => p.task_id === t.parent_id) && (
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">↳ {allTasks.find((p) => p.task_id === t.parent_id).title}</div>
                    )}
                    {t.points != null && <span className="inline-block mt-1.5 mr-1 text-[10px] font-medium rounded bg-indigo-50 text-indigo-700 px-1.5 py-0.5">{t.points} pts</span>}
                    {t.tags?.length > 0 && <div className="flex flex-wrap gap-1 mt-1.5">{t.tags.map((tag) => <Tag key={tag} tag={tag} />)}</div>}
                    {subtasksOf(t.task_id).length > 0 && (() => {
                      const subs = subtasksOf(t.task_id);
                      const open = openParents.has(t.task_id);
                      return (
                        <div className="mt-2">
                          <button type="button" onClick={(e) => { e.stopPropagation(); toggleParent(t.task_id); }}
                            className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200"
                            aria-expanded={open} data-testid={`board-subtasks-${t.task_id}`}>
                            {open ? <CaretDown size={10} weight="bold" /> : <CaretRight size={10} weight="bold" />}
                            {subs.filter(isDone).length}/{subs.length} subtasks
                          </button>
                          {open && (
                            <ul className="mt-1.5 space-y-1 border-l-2 border-slate-100 pl-2" data-testid={`board-subtask-list-${t.task_id}`}>
                              {subs.map((s) => {
                                const meta = statusMeta(s, projectMap);
                                const a = memberMap[assigneesOf(s)[0]];
                                return (
                                  <li key={s.task_id}>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); onEdit(s); }}
                                      className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-xs hover:bg-slate-50" data-testid={`board-subtask-${s.task_id}`}>
                                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: meta.color }} aria-hidden />
                                      <span className={`min-w-0 flex-1 truncate ${isDone(s) ? "text-slate-400 line-through" : "text-slate-700"}`}>{s.title}</span>
                                      <span className="shrink-0 text-[10px] text-slate-500">{meta.label}</span>
                                      {a && <span className="shrink-0 text-[10px] font-semibold text-indigo-600" title={a.name || a.email}>{initials(a)}</span>}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      );
                    })()}
                    <div className="flex items-center justify-between mt-3">
                      {who.length ? <AvatarStack ids={who} memberMap={memberMap} /> : <div className="h-6 w-6 rounded-full bg-slate-100" />}
                      <span className="text-[10px] text-slate-500 font-mono">{t.due_date?.slice(5) || ""}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            {newTask && <QuickAdd id={`board-${col.key}`} status={col.key} newTask={newTask} onCreated={reload} className="mt-2 px-2" />}
          </div>
        );
      })}
    </div>
  );
}

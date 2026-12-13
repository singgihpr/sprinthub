import React from "react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Badge } from "@/components/ui/badge";
import { AvatarStack } from "@/components/PeoplePicker";
import { Tag } from "@/components/TagPicker";
import { toast } from "sonner";
import QuickAdd from "@/components/QuickAdd";
import { assigneesOf, statusesOf, unionStatuses, taskKey } from "@/lib/tasks";
const PRIO = {
  urgent: "border-l-red-500",
  high: "border-l-orange-500",
  medium: "border-l-slate-300",
  low: "border-l-slate-200",
};

export default function BoardView({ tasks, projects, members, onEdit, reload, newTask }) {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));

  // One column per status of the projects shown.
  const shown = projects.filter((p) => tasks.some((t) => t.project_id === p.project_id));
  const columns = unionStatuses(shown.length ? shown : projects);

  const move = async (task, status) => {
    if (task.status === status) return;
    if (!statusesOf(projectMap[task.project_id]).some((x) => x.key === status)) {
      toast.error(`“${projectMap[task.project_id]?.name || "This project"}” has no such status`);
      return;
    }
    await api.patch(`/orgs/${currentOrg.org_id}/tasks/${task.task_id}`, { status });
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
        const items = tasks.filter((t) => t.status === col.key);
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
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{taskKey(t, projectMap) || projectMap[t.project_id]?.key || "—"}</span>
                      <Badge variant="secondary" className="text-[10px] capitalize">{t.type}</Badge>
                    </div>
                    <div className="text-sm font-medium text-slate-900 leading-snug">{t.title}</div>
                    {t.points != null && <span className="inline-block mt-1.5 mr-1 text-[10px] font-medium rounded bg-indigo-50 text-indigo-700 px-1.5 py-0.5">{t.points} pts</span>}
                    {t.tags?.length > 0 && <div className="flex flex-wrap gap-1 mt-1.5">{t.tags.map((tag) => <Tag key={tag} tag={tag} />)}</div>}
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

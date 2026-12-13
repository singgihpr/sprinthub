import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChatCircleText, CheckCircle } from "@phosphor-icons/react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import useTaskData from "@/lib/useTaskData";
import { assigneesOf, isDone, statusMeta, todayISO, cap } from "@/lib/tasks";
import TaskDetailPanel from "@/components/TaskDetailPanel";
import { Tag } from "@/components/TagPicker";

const PRIO = { urgent: "bg-red-100 text-red-700", high: "bg-orange-100 text-orange-700", medium: "bg-slate-100 text-slate-600", low: "bg-slate-50 text-slate-500" };
const PRIO_ORDER = { urgent: 0, high: 1, medium: 2, low: 3 };

// End of this week (Sunday), as YYYY-MM-DD in the browser's time zone.
function endOfWeek() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return d.toLocaleDateString("en-CA");
}

const BUCKETS = [
  { key: "overdue", label: "Overdue", tone: "text-red-600" },
  { key: "today", label: "Today", tone: "text-indigo-600" },
  { key: "week", label: "This week", tone: "text-slate-800" },
  { key: "later", label: "Later", tone: "text-slate-800" },
  { key: "none", label: "No due date", tone: "text-slate-500" },
];

// The open tasks assigned to me, by due date, plus comments assigned to me.
export default function MyWork() {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const { tasks, projects, members, sprints, load } = useTaskData();
  const [comments, setComments] = useState([]);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (!currentOrg) return;
    api.get(`/orgs/${currentOrg.org_id}/my-comments`).then(({ data }) => setComments(data)).catch(() => setComments([]));
  }, [currentOrg, tasks]);

  const today = todayISO();
  const weekEnd = endOfWeek();
  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
  const mine = tasks.filter((t) => !isDone(t) && assigneesOf(t).includes(user?.user_id));
  const bucketOf = (t) => {
    if (!t.due_date) return "none";
    if (t.due_date < today) return "overdue";
    if (t.due_date === today) return "today";
    return t.due_date <= weekEnd ? "week" : "later";
  };
  const sorted = [...mine].sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999")
    || (PRIO_ORDER[a.priority] ?? 2) - (PRIO_ORDER[b.priority] ?? 2));
  const groups = BUCKETS.map((b) => ({ ...b, rows: sorted.filter((t) => bucketOf(t) === b.key) }));

  // Detail panel through ?task=ID, as on the Tasks page.
  const detailId = searchParams.get("task");
  const lastDetail = useRef(null);
  const found = tasks.find((t) => t.task_id === detailId) || null;
  if (found) lastDetail.current = found;
  const detailTask = detailId ? found || lastDetail.current : null;
  const openDetail = (task) => setSearchParams((p) => { p.set("task", task.task_id); return p; });
  const closeDetail = () => setSearchParams((p) => { p.delete("task"); return p; });

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-5xl">
      <div>
        <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Focus</div>
        <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">My Work</h1>
        <p className="text-sm text-slate-500 mt-2">
          {mine.length ? `${mine.length} open task${mine.length > 1 ? "s" : ""} assigned to you` : "Nothing assigned to you right now."}
          {groups[0].rows.length > 0 && <span className="text-red-600"> · {groups[0].rows.length} overdue</span>}
        </p>
      </div>

      {comments.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg shadow-[0_8px_30px_rgb(0,0,0,0.04)]" data-testid="mywork-comments">
          <h2 className="px-4 py-3 border-b border-slate-100 text-sm font-semibold text-slate-900 flex items-center gap-2">
            <ChatCircleText size={16} /> Comments assigned to you <span className="font-normal text-slate-400">{comments.length}</span>
          </h2>
          <ul className="divide-y divide-slate-100">
            {comments.map((c) => (
              <li key={c.comment_id}>
                <button type="button" onClick={() => openDetail({ task_id: c.task_id })} className="w-full text-left px-4 py-2.5 hover:bg-slate-50 text-sm">
                  <span className="text-slate-800 line-clamp-1">{c.body}</span>
                  <span className="text-xs text-slate-500">{c.author_name} · on {c.task_title}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {mine.length === 0 && comments.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-slate-500">
          <CheckCircle size={32} className="mx-auto text-emerald-500 mb-2" /> All clear.
        </div>
      )}

      {groups.filter((g) => g.rows.length).map((g) => (
        <section key={g.key} className="bg-white border border-slate-200 rounded-lg shadow-[0_8px_30px_rgb(0,0,0,0.04)]" data-testid={`mywork-${g.key}`}>
          <h2 className={`px-4 py-3 border-b border-slate-100 text-sm font-semibold ${g.tone}`}>
            {g.label} <span className="font-normal text-slate-400">{g.rows.length}</span>
          </h2>
          <ul className="divide-y divide-slate-100">
            {g.rows.map((t) => {
              const st = statusMeta(t, projectMap);
              return (
                <li key={t.task_id}>
                  <button type="button" onClick={() => openDetail(t)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left text-sm hover:bg-slate-50" data-testid={`mywork-task-${t.task_id}`}>
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ background: st.color }} title={st.label} />
                    <span className="font-medium text-slate-900 min-w-0 flex-1 truncate">{t.title}</span>
                    {(t.tags || []).slice(0, 3).map((x) => <Tag key={x} tag={x} />)}
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{projectMap[t.project_id]?.key || "—"}</span>
                    <span className={`text-[11px] px-2 py-0.5 rounded ${PRIO[t.priority] || PRIO.medium}`}>{cap(t.priority || "medium")}</span>
                    <span className={`w-24 text-right text-xs ${g.key === "overdue" ? "text-red-600 font-medium" : "text-slate-500"}`}>{t.due_date || "—"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <TaskDetailPanel
        open={Boolean(detailTask)} onOpenChange={(o) => { if (!o) closeDetail(); }}
        task={detailTask} allTasks={tasks} navList={sorted} onOpenTask={openDetail}
        projects={projects} members={members} sprints={sprints} onChanged={load}
      />
    </div>
  );
}

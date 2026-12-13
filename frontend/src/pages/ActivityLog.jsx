import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FolderOpen, User } from "@phosphor-icons/react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import useTaskData from "@/lib/useTaskData";
import { describeActivity, initials, personName, unionStatuses } from "@/lib/tasks";
import { Combobox } from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";

const dayLabel = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeLabel = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

// Every change in the workspace: who changed what, and when. Kept after a task is deleted.
export default function ActivityLog() {
  const { currentOrg } = useOrg();
  const { projects, members, sprints } = useTaskData();
  const [who, setWho] = useState("all");
  const [projectId, setProjectId] = useState("all");
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const fetchPage = useCallback(async (before) => {
    const params = { limit: 50 };
    if (who !== "all") params.user_id = who;
    if (projectId !== "all") params.project_id = projectId;
    if (before) params.before = before;
    setLoading(true);
    try {
      const { data } = await api.get(`/orgs/${currentOrg.org_id}/activity`, { params });
      setItems((prev) => (before ? [...prev, ...data.items] : data.items));
      setNext(data.next_before);
      setErr("");
    } catch (e) {
      setErr(e.response?.status === 403 ? "You need the owner, admin or manager role to view the activity log." : "Could not load the activity log.");
    } finally {
      setLoading(false);
    }
  }, [currentOrg, who, projectId]);
  useEffect(() => { if (currentOrg) fetchPage(null); }, [currentOrg, fetchPage]);

  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
  const sprintMap = Object.fromEntries(sprints.map((s) => [s.sprint_id, s]));
  const statusMap = Object.fromEntries(unionStatuses(projects).map((x) => [x.key, x]));
  const maps = { memberMap, projectMap, sprintMap, statusMap };

  const days = [];
  for (const a of items) {
    const label = dayLabel(a.created_at);
    if (days[days.length - 1]?.label !== label) days.push({ label, rows: [] });
    days[days.length - 1].rows.push(a);
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Audit</div>
        <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Activity Log</h1>
        <p className="text-sm text-slate-500 mt-2">Who changed what, and when, across {currentOrg?.name?.trim()}. Deleted tasks keep their history.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Combobox value={who} onValueChange={setWho} data-testid="activity-user-filter"
          options={[{ value: "all", label: "Everyone" }, ...members.map((m) => ({ value: m.user_id, label: personName(m) }))]}
          icon={<User size={14} className="mr-1 text-slate-400 shrink-0" />} className="h-10 w-full sm:w-52 bg-card" />
        <Combobox value={projectId} onValueChange={setProjectId} data-testid="activity-project-filter"
          options={[{ value: "all", label: "All projects" }, ...projects.map((p) => ({ value: p.project_id, label: p.name }))]}
          icon={<FolderOpen size={14} className="mr-1 text-slate-400 shrink-0" />} className="h-10 w-full sm:w-52 bg-card" />
      </div>

      {err ? <p className="text-sm text-red-600">{err}</p> : (
        <div className="bg-card border border-slate-200 rounded-lg shadow-[0_8px_30px_rgb(0,0,0,0.04)]" data-testid="activity-log">
          {days.length === 0 && !loading && <p className="p-8 text-center text-sm text-slate-500">No activity yet.</p>}
          {days.map((d) => (
            <section key={d.label}>
              <h2 className="sticky top-0 bg-slate-50 border-b border-slate-200 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-600">{d.label}</h2>
              <ul className="divide-y divide-slate-100">
                {d.rows.map((a) => {
                  const m = memberMap[a.user_id];
                  const project = projectMap[a.project_id];
                  return (
                    <li key={a.activity_id} className="flex gap-3 px-4 py-3 text-sm" data-testid="activity-row">
                      <span className="h-8 w-8 shrink-0 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold inline-flex items-center justify-center">{initials(m)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-slate-700">
                          <span className="font-medium text-slate-900">{m ? personName(m) : a.actor_name || "A former member"}</span> {describeActivity(a, maps)}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-2">
                          {a.task_id && (a.task_exists
                            ? <Link to={`/tasks/${a.task_id}`} className="text-indigo-600 hover:underline truncate max-w-xs">{a.task_title || "Untitled task"}</Link>
                            : <span className="line-through truncate max-w-xs" title="This task was deleted">{a.task_title || "Deleted task"}</span>)}
                          {a.doc_id && a.action !== "doc_deleted" && <Link to={`/docs/${a.doc_id}`} className="text-indigo-600 hover:underline truncate max-w-xs">{a.doc_title || "Doc"}</Link>}
                          {(project?.name || a.project_name) && <span>· {project?.name || a.project_name}</span>}
                        </p>
                      </div>
                      <time className="text-xs text-slate-400 shrink-0" dateTime={a.created_at} title={new Date(a.created_at).toLocaleString()}>{timeLabel(a.created_at)}</time>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {next && (
            <div className="border-t border-slate-100 p-3 text-center">
              <Button variant="outline" size="sm" disabled={loading} onClick={() => fetchPage(next)} data-testid="activity-load-more">Load older</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

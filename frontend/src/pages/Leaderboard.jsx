import React, { useEffect, useMemo, useState } from "react";
import { Trophy, Medal, Lightning, Target, CalendarCheck, Fire, FolderOpen, CalendarBlank } from "@phosphor-icons/react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { fmtDuration, initials } from "@/lib/tasks";

const PERIODS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "year", label: "This year" },
  { value: "custom", label: "Custom range" },
];
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const BADGE_ICON = { on_time: CalendarCheck, finisher: Target, consistent: Fire, high_priority: Lightning };
const PODIUM = ["bg-amber-50 border-amber-200 text-amber-700", "bg-slate-100 border-slate-200 text-slate-600", "bg-orange-50 border-orange-200 text-orange-700"];

function Badges({ keys, rules }) {
  return (
    <div className="flex flex-wrap gap-1">
      {keys.map((k) => {
        const Icon = BADGE_ICON[k] || Medal;
        const b = rules.badges[k];
        return (
          <span key={k} title={b?.rule} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700" data-testid={`badge-${k}`}>
            <Icon size={12} weight="fill" /> {b?.label || k}
          </span>
        );
      })}
    </div>
  );
}

function Avatar({ row, size = "h-9 w-9 text-xs" }) {
  return row.picture
    ? <img src={row.picture} alt="" className={`${size} rounded-full object-cover`} />
    : <span className={`${size} inline-flex items-center justify-center rounded-full bg-indigo-50 font-semibold text-indigo-700`}>{initials(row)}</span>;
}

// Points per person for a period: completed tasks by priority, on-time bonus, logged hours; with badges.
export default function Leaderboard() {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const [period, setPeriod] = useState("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [projectId, setProjectId] = useState("all");
  const [projects, setProjects] = useState([]);
  const [data, setData] = useState(null);

  const range = useMemo(() => {
    const today = new Date();
    const back = (n) => { const s = new Date(today); s.setDate(today.getDate() - n); return isoLocal(s); };
    if (period === "7d") return { start: back(6), end: isoLocal(today) };
    if (period === "30d") return { start: back(29), end: isoLocal(today) };
    if (period === "month") return { start: isoLocal(new Date(today.getFullYear(), today.getMonth(), 1)), end: isoLocal(today) };
    if (period === "last_month") return { start: isoLocal(new Date(today.getFullYear(), today.getMonth() - 1, 1)), end: isoLocal(new Date(today.getFullYear(), today.getMonth(), 0)) };
    if (period === "year") return { start: isoLocal(new Date(today.getFullYear(), 0, 1)), end: isoLocal(today) };
    if (period === "custom" && customStart && customEnd) return { start: customStart, end: customEnd };
    return null;
  }, [period, customStart, customEnd]);

  useEffect(() => {
    if (currentOrg) api.get(`/orgs/${currentOrg.org_id}/projects`).then(({ data }) => setProjects(data));
  }, [currentOrg]);

  useEffect(() => {
    if (!currentOrg || !range) return;
    const params = { ...range, ...(projectId !== "all" ? { project_id: projectId } : {}) };
    setData(null);
    api.get(`/orgs/${currentOrg.org_id}/leaderboard`, { params }).then(({ data }) => setData(data));
  }, [currentOrg, range, projectId]);

  const rows = data?.rows || [];
  const top = rows.filter((r) => r.points > 0).slice(0, 3);
  const rules = data?.rules;

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Achievements</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Leaderboard</h1>
          <p className="text-sm text-slate-500 mt-2">Points from completed tasks, on-time delivery and logged time.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Combobox className="h-10 w-52 bg-card" value={projectId} onValueChange={setProjectId} icon={<FolderOpen size={14} className="mr-2 text-slate-400" />}
            options={[{ value: "all", label: "All projects" }, ...projects.map((p) => ({ value: p.project_id, label: p.name }))]} data-testid="leaderboard-project" />
          <Combobox className="h-10 w-44 bg-card" value={period} onValueChange={setPeriod} icon={<CalendarBlank size={14} className="mr-2 text-slate-400" />}
            options={PERIODS} data-testid="leaderboard-period" />
          {period === "custom" && (
            <>
              <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="h-10 w-40 bg-card" aria-label="Start date" />
              <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="h-10 w-40 bg-card" aria-label="End date" />
            </>
          )}
        </div>
      </div>

      {!data ? <p className="text-sm text-slate-500">{range ? "Loading…" : "Choose a start and end date."}</p> : (
        <>
          {top.length > 0 && (
            <div className="grid gap-4 md:grid-cols-3" data-testid="leaderboard-podium">
              {top.map((r, i) => (
                <div key={r.user_id} className="rounded-xl border border-slate-200 bg-card p-5 flex items-center gap-4">
                  <span className={`h-10 w-10 shrink-0 rounded-full border inline-flex items-center justify-center font-display text-lg font-semibold ${PODIUM[r.rank - 1] || PODIUM[2]}`}
                    aria-label={`Rank ${r.rank}`}>{r.rank}</span>
                  <Avatar row={r} size="h-12 w-12 text-sm" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="truncate font-semibold text-slate-900">{r.name}{r.user_id === user?.user_id && <span className="ml-1 text-xs font-normal text-slate-500">(you)</span>}</div>
                    <div className="font-display text-2xl font-semibold text-indigo-600">{r.points} <span className="text-sm font-normal text-slate-500">points</span></div>
                    <Badges keys={r.badges} rules={rules} />
                  </div>
                  {i === 0 && <Trophy size={28} weight="fill" className="shrink-0 text-amber-500" aria-hidden />}
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-card overflow-x-auto">
            <table className="w-full text-sm" data-testid="leaderboard-table">
              <thead className="text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 w-14">#</th><th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3 text-right">Points</th><th className="px-4 py-3 text-right">Tasks done</th>
                  <th className="px-4 py-3 text-right">On time</th><th className="px-4 py-3 text-right">Logged</th><th className="px-4 py-3">Badges</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.user_id} className={`border-b border-slate-100 last:border-0 ${r.user_id === user?.user_id ? "bg-indigo-50/60" : ""}`} data-testid={`leaderboard-row-${r.user_id}`}>
                    <td className="px-4 py-3 font-semibold text-slate-500">{r.rank}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar row={r} />
                        <div>
                          <div className="font-medium text-slate-900">{r.name}{r.user_id === user?.user_id && <span className="ml-1 text-xs font-normal text-slate-500">(you)</span>}</div>
                          <div className="text-xs capitalize text-slate-500">{r.role}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-display text-lg font-semibold text-slate-900">{r.points}</div>
                      <div className="text-[11px] text-slate-500" title="Task points + on-time bonus + hour points">{r.breakdown.tasks} + {r.breakdown.on_time} + {r.breakdown.hours}</div>
                    </td>
                    <td className="px-4 py-3 text-right">{r.completed}</td>
                    <td className="px-4 py-3 text-right">{r.with_due ? `${Math.round((r.on_time_count / r.with_due) * 100)}% (${r.on_time_count}/${r.with_due})` : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs">{fmtDuration(r.minutes)}</td>
                    <td className="px-4 py-3"><Badges keys={r.badges} rules={rules} /></td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No members yet.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="grid gap-4 md:grid-cols-2" data-testid="leaderboard-rules">
            <div className="rounded-xl border border-slate-200 bg-card p-5 text-sm text-slate-600 space-y-1.5">
              <h2 className="font-semibold text-slate-900 mb-2">How points are counted</h2>
              <p>Each completed task, for each assignee: Low {rules.priority_points.low}, Medium {rules.priority_points.medium}, High {rules.priority_points.high}, Urgent {rules.priority_points.urgent}.</p>
              <p>+{rules.on_time_bonus} when it was done on or before its due date.</p>
              <p>+{rules.points_per_hour} per full hour of logged time.</p>
              <p className="text-xs text-slate-500">Only tasks completed in the period and in projects you can see count. Guests are not ranked.</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-card p-5 text-sm text-slate-600 space-y-2">
              <h2 className="font-semibold text-slate-900 mb-2">Badges</h2>
              {Object.entries(rules.badges).map(([k, b]) => (
                <div key={k} className="flex items-start gap-2"><div className="shrink-0"><Badges keys={[k]} rules={rules} /></div><span>{b.rule}</span></div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

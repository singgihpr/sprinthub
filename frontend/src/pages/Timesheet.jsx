import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CaretLeft, CaretRight, CaretDown, DownloadSimple, FolderOpen, User } from "@phosphor-icons/react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import useTaskData from "@/lib/useTaskData";
import { fmtDuration, initials, personName } from "@/lib/tasks";
import { csvEscape } from "@/lib/analyticsExport";
import { Combobox } from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const iso = (d) => d.toLocaleDateString("en-CA");
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
const short = (d) => d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const hours = (m) => (m ? fmtDuration(m) : "");

// Columns for the period: the 7 days of a week, or the weeks (Mon–Sun) of a month.
function periodOf(mode, anchor) {
  if (mode === "week") {
    const start = mondayOf(anchor);
    const cols = [...Array(7)].map((_, i) => { const d = addDays(start, i); return { key: iso(d), label: short(d), from: iso(d), to: iso(d) }; });
    return { start: iso(start), end: iso(addDays(start, 6)), cols, title: `${short(start)} – ${short(addDays(start, 6))}` };
  }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const cols = [];
  for (let w = mondayOf(first); w <= last; w = addDays(w, 7)) {
    const from = w < first ? first : w;
    const to = addDays(w, 6) > last ? last : addDays(w, 6);
    cols.push({ key: iso(from), label: `${from.getDate()}–${to.getDate()}`, from: iso(from), to: iso(to) });
  }
  return { start: iso(first), end: iso(last), cols, title: first.toLocaleDateString(undefined, { month: "long", year: "numeric" }) };
}

const Running = () => (
  <span className="inline-flex items-center gap-1.5 text-xs font-normal text-orange-600 whitespace-nowrap" title="This timer is still running. Its time so far is counted here and saved when it stops.">
    <span className="h-2 w-2 rounded-full bg-orange-500 timer-active" />Running
  </span>
);

const NeedsReview = () => (
  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800 whitespace-nowrap" title="Includes a timer that stopped on its own at the 6-hour limit. Open the task to check that time.">Check time</span>
);
const unchecked = (e) => e.needs_review && !e.running;

// Hours per person per day (or week), with each person's tasks underneath. Exports to CSV.
export default function Timesheet() {
  const { currentOrg } = useOrg();
  const { projects, members } = useTaskData();
  const isMember = currentOrg?.role === "member";
  const [mode, setMode] = useState("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [who, setWho] = useState("all");
  const [projectId, setProjectId] = useState("all");
  const [entries, setEntries] = useState([]);
  const [open, setOpen] = useState({});
  const [err, setErr] = useState("");
  const period = periodOf(mode, anchor);

  useEffect(() => {
    if (!currentOrg) return;
    const params = { start: period.start, end: period.end, include_running: true };
    if (who !== "all") params.user_id = who;
    if (projectId !== "all") params.project_id = projectId;
    let stale = false; // the filters changed while a request was on its way
    const load = () => api.get(`/orgs/${currentOrg.org_id}/timesheet`, { params })
      .then(({ data }) => { if (!stale) { setEntries(data); setErr(""); } })
      .catch((e) => { if (!stale) setErr(e.response?.data?.detail || "Could not load the timesheet."); });
    load();
    // Running timers count along: refresh every minute and when your own timer starts or stops.
    const every = setInterval(load, 60000);
    window.addEventListener("timer-changed", load);
    window.addEventListener("data-changed", load);
    return () => {
      stale = true; clearInterval(every);
      window.removeEventListener("timer-changed", load);
      window.removeEventListener("data-changed", load);
    };
  }, [currentOrg, period.start, period.end, who, projectId]);

  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
  const colOf = (date) => period.cols.find((c) => date >= c.from && date <= c.to)?.key;
  const sum = (list) => {
    const by = {};
    for (const e of list) { const k = colOf(e.date); by[k] = (by[k] || 0) + e.minutes; }
    return by;
  };
  const people = [...new Set(entries.map((e) => e.user_id))]
    .map((id) => {
      const mine = entries.filter((e) => e.user_id === id);
      const tasks = [...new Set(mine.map((e) => e.task_id))].map((tid) => {
        const rows = mine.filter((e) => e.task_id === tid);
        return { id: tid, title: rows[0].task_title, project: projectMap[rows[0].project_id], running: rows.some((e) => e.running), review: rows.some(unchecked), by: sum(rows), total: rows.reduce((n, e) => n + e.minutes, 0) };
      }).sort((a, b) => b.total - a.total);
      return { id, member: memberMap[id], running: mine.some((e) => e.running), review: mine.some(unchecked), by: sum(mine), total: mine.reduce((n, e) => n + e.minutes, 0), tasks };
    })
    .sort((a, b) => personName(a.member).localeCompare(personName(b.member)));
  const totals = sum(entries);
  const grand = entries.reduce((n, e) => n + e.minutes, 0);

  const move = (n) => setAnchor((a) => (mode === "week" ? addDays(a, 7 * n) : new Date(a.getFullYear(), a.getMonth() + n, 1)));
  const exportCsv = () => {
    const header = ["Date", "Person", "Email", "Project", "Task", "Hours", "Minutes", "Note"];
    const rows = entries.map((e) => {
      const m = memberMap[e.user_id];
      return [e.date, m?.name || "", m?.email || "", projectMap[e.project_id]?.name || "", e.task_title, (e.minutes / 60).toFixed(2), e.minutes, e.running ? "Timer still running" : e.needs_review ? "Timer stopped at 6h, not checked" : e.note || ""];
    });
    const csv = [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url; a.download = `timesheet_${period.start}_${period.end}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const cell = "px-3 py-2 text-right tabular-nums whitespace-nowrap";
  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Time</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Timesheet</h1>
          <p className="text-sm text-slate-500 mt-2">{isMember ? "Your logged time." : "Logged time per person."} Click a person to see their tasks.</p>
        </div>
        <Button variant="outline" className="gap-2" onClick={exportCsv} disabled={!entries.length} data-testid="timesheet-export">
          <DownloadSimple size={16} /> Export CSV
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={mode} onValueChange={setMode}>
          <TabsList className="bg-card border border-slate-200 h-10 p-1">
            <TabsTrigger value="week" data-testid="timesheet-week" className="data-[state=active]:bg-indigo-600 data-[state=active]:text-white">Week</TabsTrigger>
            <TabsTrigger value="month" data-testid="timesheet-month" className="data-[state=active]:bg-indigo-600 data-[state=active]:text-white">Month</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-10 w-10" onClick={() => move(-1)} aria-label="Previous period"><CaretLeft size={16} /></Button>
          <span className="min-w-48 text-center text-sm font-medium text-slate-800" data-testid="timesheet-period">{period.title}</span>
          <Button variant="outline" size="icon" className="h-10 w-10" onClick={() => move(1)} aria-label="Next period"><CaretRight size={16} /></Button>
          <Button variant="ghost" className="h-10" onClick={() => setAnchor(new Date())}>Today</Button>
        </div>
        {!isMember && (
          <Combobox value={who} onValueChange={setWho} data-testid="timesheet-user-filter"
            options={[{ value: "all", label: "Everyone" }, ...members.map((m) => ({ value: m.user_id, label: personName(m) }))]}
            icon={<User size={14} className="mr-1 text-slate-400 shrink-0" />} className="h-10 w-full sm:w-48 bg-card" />
        )}
        <Combobox value={projectId} onValueChange={setProjectId} data-testid="timesheet-project-filter"
          options={[{ value: "all", label: "All projects" }, ...projects.map((p) => ({ value: p.project_id, label: p.name }))]}
          icon={<FolderOpen size={14} className="mr-1 text-slate-400 shrink-0" />} className="h-10 w-full sm:w-48 bg-card" />
      </div>

      {err ? <p className="text-sm text-red-600">{err}</p> : (
        <div className="bg-card border border-slate-200 rounded-lg overflow-x-auto shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <table className="w-full text-sm" data-testid="timesheet-table">
            <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-3 font-medium min-w-56">{mode === "week" ? "Person" : "Person · week"}</th>
                {period.cols.map((c) => <th key={c.key} className="px-3 py-3 font-medium text-right whitespace-nowrap">{c.label}</th>)}
                <th className="px-4 py-3 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {people.length === 0 && (
                <tr><td colSpan={period.cols.length + 2} className="px-4 py-10 text-center text-slate-500">No time logged in this period.</td></tr>
              )}
              {people.map((p) => (
                <React.Fragment key={p.id}>
                  <tr className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} data-testid={`timesheet-person-${p.id}`}>
                    <td className="px-4 py-2">
                      <span className="flex items-center gap-2">
                        <CaretDown size={14} className={`text-slate-400 transition-transform ${open[p.id] ? "" : "-rotate-90"}`} />
                        <span className="h-7 w-7 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold inline-flex items-center justify-center">{initials(p.member)}</span>
                        <span className="font-medium text-slate-900">{p.member ? personName(p.member) : "A former member"}</span>
                        {p.running && <Running />}
                        {p.review && <NeedsReview />}
                      </span>
                    </td>
                    {period.cols.map((c) => <td key={c.key} className={`${cell} text-slate-800`}>{hours(p.by[c.key])}</td>)}
                    <td className={`${cell} px-4 font-semibold text-slate-900`}>{hours(p.total)}</td>
                  </tr>
                  {open[p.id] && p.tasks.map((t) => (
                    <tr key={t.id} className="bg-slate-50/50 text-slate-600">
                      <td className="pl-14 pr-4 py-1.5">
                        <Link to={`/tasks/${t.id}`} className="hover:text-indigo-600 hover:underline">{t.title}</Link>
                        {t.project && <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{t.project.key || t.project.name}</span>}
                        {t.running && <span className="ml-2"><Running /></span>}
                        {t.review && <span className="ml-2"><NeedsReview /></span>}
                      </td>
                      {period.cols.map((c) => <td key={c.key} className={`${cell} py-1.5`}>{hours(t.by[c.key])}</td>)}
                      <td className={`${cell} px-4 py-1.5`}>{hours(t.total)}</td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
            {people.length > 0 && (
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <tr>
                  <td className="px-4 py-2">Total</td>
                  {period.cols.map((c) => <td key={c.key} className={cell}>{hours(totals[c.key])}</td>)}
                  <td className={`${cell} px-4`} data-testid="timesheet-total">{hours(grand)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

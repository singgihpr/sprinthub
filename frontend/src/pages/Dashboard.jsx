import React, { useEffect, useState, useMemo, useRef } from "react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import InfoTip from "@/components/InfoTip";
import { CheckCircle, Clock, ListChecks, TrendUp, CalendarBlank, FileCsv, FilePdf, FolderOpen, WarningCircle } from "@phosphor-icons/react";
import { ResponsiveContainer, XAxis, YAxis, Tooltip, BarChart, Bar, CartesianGrid, PieChart, Pie, Cell } from "recharts";
import { inProject, projectMapOf } from "@/lib/tasks";
import { exportCSV, exportPDF, buildReport } from "@/lib/analyticsExport";


const PERIODS = [
  { v: "7d", l: "Last 7 days" },
  { v: "30d", l: "Last 30 days" },
  { v: "month", l: "This month" },
  { v: "last_month", l: "Last month" },
  { v: "year", l: "This year" },
  { v: "custom", l: "Custom range" },
];

const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const fmtMinutes = (m) => `${Math.floor(m / 60)}h ${m % 60}m`;

// One row per day, or per week (from Monday) when the period is too long for daily bars.
function trendRows(data) {
  const days = data.time_series.map((t, i) => ({ date: t.date, minutes: t.minutes, completed: data.completed_series[i]?.completed || 0 }));
  const weekly = days.length > 31;
  const rows = new Map();
  for (const d of days) {
    let key = d.date;
    if (weekly) {
      const monday = new Date(`${d.date}T00:00:00Z`);
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
      key = monday.toISOString().slice(0, 10);
    }
    const row = rows.get(key) || { date: key, minutes: 0, completed: 0 };
    row.minutes += d.minutes; row.completed += d.completed;
    rows.set(key, row);
  }
  return { weekly, rows: [...rows.values()].map((r) => ({ ...r, hours: r.minutes / 60 })) };
}

// Tasks and hours have different units, so each gets its own chart and scale; syncId shares the hover.
function TrendChart({ title, rows, weekly, dataKey, color, showDates = false, tickFormatter, format, ...axis }) {
  return (
    <div data-testid={`trend-${dataKey}`}>
      <div className="flex items-center gap-2 text-xs font-medium text-slate-600 mb-2">
        <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />{title}
      </div>
      <ResponsiveContainer width="100%" height={showDates ? 140 : 115}>
        <BarChart data={rows} syncId="activity-trend" margin={{ top: 5, right: 5, bottom: showDates ? 0 : 6, left: 0 }}>
          <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="date" hide={!showDates} interval="equidistantPreserveStart" tick={{ fontSize: 11, fill: "#64748B" }} tickFormatter={(d) => d.slice(5)} axisLine={false} tickLine={false} />
          <YAxis width={44} tickCount={4} interval={0} tick={{ fontSize: 11, fill: "#64748B" }} tickFormatter={tickFormatter} axisLine={false} tickLine={false} {...axis} />
          <Tooltip cursor={{ fill: "#94A3B8", fillOpacity: 0.15 }} contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
            labelFormatter={(d) => (weekly ? `Week of ${d}` : d)} formatter={(v, name, item) => [format(item.payload), name]} />
          <Bar dataKey={dataKey} name={title} fill={color} radius={[3, 3, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function Dashboard({ withPeriodFilter = false }) {
  const { currentOrg } = useOrg();
  const [data, setData] = useState(null);
  const [period, setPeriod] = useState("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [projectId, setProjectId] = useState("all");
  const [entries, setEntries] = useState([]);
  const [refData, setRefData] = useState({ tasks: [], projects: [], members: [], sprints: [] });
  const isGuest = currentOrg?.role === "guest";
  const [exporting, setExporting] = useState(false);
  const chartsRef = useRef(null);

  const range = useMemo(() => {
    if (!withPeriodFilter) return null;
    const today = new Date();
    if (period === "7d") { const s = new Date(today); s.setDate(today.getDate() - 6); return { start: isoLocal(s), end: isoLocal(today) }; }
    if (period === "30d") { const s = new Date(today); s.setDate(today.getDate() - 29); return { start: isoLocal(s), end: isoLocal(today) }; }
    if (period === "month") { const s = new Date(today.getFullYear(), today.getMonth(), 1); return { start: isoLocal(s), end: isoLocal(today) }; }
    if (period === "last_month") return { start: isoLocal(new Date(today.getFullYear(), today.getMonth() - 1, 1)), end: isoLocal(new Date(today.getFullYear(), today.getMonth(), 0)) };
    if (period === "year") return { start: isoLocal(new Date(today.getFullYear(), 0, 1)), end: isoLocal(today) };
    if (period === "custom" && customStart && customEnd) return { start: customStart, end: customEnd };
    return null;
  }, [withPeriodFilter, period, customStart, customEnd]);

  useEffect(() => {
    if (!currentOrg) return;
    const params = withPeriodFilter && range ? { start: range.start, end: range.end } : {};
    if (withPeriodFilter && projectId !== "all") params.project_id = projectId;
    setData(null);
    api.get(`/orgs/${currentOrg.org_id}/analytics`, { params }).then((r) => setData(r.data));
  }, [currentOrg, withPeriodFilter, range, projectId]);

  // Timesheet entries for the report (members get only their own; guests have none).
  useEffect(() => {
    if (!currentOrg || !withPeriodFilter || !range || isGuest) { setEntries([]); return; }
    const params = { start: range.start, end: range.end };
    if (projectId !== "all") params.project_id = projectId;
    api.get(`/orgs/${currentOrg.org_id}/timesheet`, { params }).then((r) => setEntries(r.data)).catch(() => setEntries([]));
  }, [currentOrg, withPeriodFilter, range, projectId, isGuest]);

  useEffect(() => {
    if (!currentOrg || !withPeriodFilter) return;
    Promise.all([
      api.get(`/orgs/${currentOrg.org_id}/tasks`),
      api.get(`/orgs/${currentOrg.org_id}/projects`),
      api.get(`/orgs/${currentOrg.org_id}/members`),
      api.get(`/orgs/${currentOrg.org_id}/sprints`),
    ]).then(([t, p, m, sp]) => setRefData({ tasks: t.data, projects: p.data, members: m.data, sprints: sp.data }));
  }, [currentOrg, withPeriodFilter]);

  const projectMap = useMemo(() => projectMapOf(refData.projects, refData.tasks), [refData.projects, refData.tasks]);
  const memberMap = useMemo(() => Object.fromEntries(refData.members.map((m) => [m.user_id, m])), [refData.members]);
  const scopedTasks = useMemo(() => {
    if (!range) return [];
    // Same rule as the backend: every task that existed by the end of the period.
    return refData.tasks.filter((t) => (!t.created_at || isoLocal(new Date(t.created_at)) <= range.end) && (projectId === "all" || inProject(t, projectId)));
  }, [refData.tasks, range, projectId]);
  const project = projectId === "all" ? null : projectMap[projectId];
  const report = useMemo(() => (range && !isGuest
    ? buildReport({ entries, tasks: scopedTasks, sprints: refData.sprints.filter((sp) => projectId === "all" || sp.project_id === projectId), projectMap, memberMap, end: range.end })
    : []), [range, isGuest, entries, scopedTasks, refData.sprints, projectId, projectMap, memberMap]);

  const doExportCSV = () => exportCSV({ orgName: currentOrg.name, range, data, tasks: scopedTasks, projectMap, memberMap, project, report, entries });
  const doExportPDF = async () => {
    setExporting(true);
    try {
      await exportPDF({ orgName: currentOrg.name, range, data, tasks: scopedTasks, projectMap, memberMap, chartsEl: chartsRef.current, project, report });
    } finally {
      setExporting(false);
    }
  };

  if (!currentOrg) return <div className="p-8 text-slate-500">Loading workspace…</div>;

  const trendLabel = withPeriodFilter && range
    ? `${range.start} → ${range.end}`
    : "last 7 days";

  return (
    <div className="p-8 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">{withPeriodFilter ? "Insights" : "Overview"}</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">{withPeriodFilter ? "Analytics" : "Dashboard"}</h1>
          <p className="text-sm text-slate-500 mt-2">Achievements and productivity across {project ? project.name : currentOrg.name?.trim()}.</p>
        </div>
        {withPeriodFilter && (
          <div className="flex flex-wrap items-center gap-2" data-testid="analytics-period-controls">
            <Combobox value={projectId} onValueChange={setProjectId} data-testid="analytics-project-select"
              options={[{ value: "all", label: "All projects" }, ...refData.projects.map((p) => ({ value: p.project_id, label: p.name }))]}
              icon={<FolderOpen size={14} className="mr-1 text-slate-400 shrink-0" />} className="h-10 w-48 bg-card" />
            <CalendarBlank size={16} className="text-slate-400" />
            <Combobox value={period} onValueChange={setPeriod}
              options={PERIODS.map((p) => ({ value: p.v, label: p.l }))}
              className="h-10 w-44 bg-card" data-testid="analytics-period-select" />
            {period === "custom" && (
              <>
                <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="h-10 w-40 bg-card" data-testid="analytics-custom-start" />
                <span className="text-slate-400 text-sm">→</span>
                <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="h-10 w-40 bg-card" data-testid="analytics-custom-end" />
              </>
            )}
            <Button variant="outline" size="sm" className="h-10 gap-2 bg-card" onClick={doExportCSV} disabled={!data || !range} data-testid="export-csv-btn">
              <FileCsv size={16} weight="duotone" /> CSV
            </Button>
            <Button variant="outline" size="sm" className="h-10 gap-2 bg-card" onClick={doExportPDF} disabled={!data || !range || exporting} data-testid="export-pdf-btn">
              <FilePdf size={16} weight="duotone" /> {exporting ? "Exporting…" : "PDF"}
            </Button>
          </div>
        )}
      </div>

      {!data ? (
        <div className="text-slate-500">Loading analytics…</div>
      ) : (
        <>
          <DashboardBody data={data} trendLabel={trendLabel} chartsRef={chartsRef} inPeriod={Boolean(withPeriodFilter && range)} />
          {report.length > 0 && <ReportTables report={report} ownOnly={currentOrg.role === "member"} />}
        </>
      )}
    </div>
  );
}

function DashboardBody({ data, trendLabel, chartsRef, inPeriod = false }) {
  // Status labels and colors come with the data (projects can define their own statuses).
  const pie = Object.entries(data.by_status).map(([k, v]) => ({ name: data.statuses?.[k]?.label || k, value: v, key: k, color: data.statuses?.[k]?.color || "#94A3B8" }));
  const trend = trendRows(data);
  const totalHours = (data.total_logged_minutes / 60).toFixed(1);

  const stats = [
    { icon: ListChecks, label: "Total Tasks", value: data.total_tasks, tone: "text-slate-700 bg-slate-100",
      tip: inPeriod
        ? "All tasks that existed by the end of this period, across all projects and statuses."
        : "Total tasks in the workspace, across all projects and statuses." },
    { icon: CheckCircle, label: "Completed", value: data.completed_tasks, tone: "text-emerald-700 bg-emerald-100",
      tip: inPeriod ? "Tasks marked as Done by the end of this period." : "Tasks currently marked as Done." },
    { icon: TrendUp, label: "Completion Rate", value: `${data.completion_rate.toFixed(0)}%`, tone: "text-indigo-700 bg-indigo-100",
      tip: "Completed ÷ total tasks, as a percentage." },
    { icon: Clock, label: "Hours Logged", value: totalHours, tone: "text-orange-700 bg-orange-100",
      tip: "Total time the team tracked on tasks, in hours." },
    ...(inPeriod ? [{ icon: WarningCircle, label: "Overdue", value: data.overdue_tasks ?? 0, tone: "text-red-700 bg-red-100",
      tip: "Open tasks past their due date at the end of this period (or today, if earlier)." }] : []),
  ];

  return (
    <>
      <div className={`grid grid-cols-2 gap-4 ${stats.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {stats.map((s, i) => (
          <Card key={i} className="p-6 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]" data-testid={`stat-card-${i}`}>
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${s.tone}`}>
              <s.icon size={20} weight="duotone" />
            </div>
            <InfoTip text={s.tip} className="block mt-4">
              <div className="text-3xl font-display font-semibold tracking-tight">{s.value}</div>
              <div className="text-sm text-slate-500 mt-1">{s.label}</div>
            </InfoTip>
          </Card>
        ))}
      </div>

      <div ref={chartsRef} className="space-y-6 bg-card">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="font-display font-semibold text-lg">Activity trend</h3>
              <p className="text-xs text-slate-500 mt-1">Tasks completed and hours logged per {trend.weekly ? "week" : "day"} ({trendLabel})</p>
            </div>
          </div>
          <div className="space-y-4">
            <TrendChart title="Tasks completed" dataKey="completed" color="#F97316" rows={trend.rows} weekly={trend.weekly} allowDecimals={false} format={(r) => r.completed} />
            <TrendChart title="Hours logged" dataKey="hours" color="#4F46E5" rows={trend.rows} weekly={trend.weekly} showDates tickFormatter={(h) => `${+h.toFixed(2)}h`} format={(r) => fmtMinutes(r.minutes)} />
          </div>
        </Card>

        <Card className="p-6 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <h3 className="font-display font-semibold text-lg mb-6">Status breakdown</h3>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie data={pie} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80} paddingAngle={2}>
                {pie.map((p) => <Cell key={p.key} fill={p.color} />)}
              </Pie>
              <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
          <div className="mt-4 space-y-2">
            {pie.map((p) => (
              <div key={p.key} className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />
                  <span className="text-slate-600">{p.name}</span>
                </div>
                <span className="font-medium text-slate-900">{p.value}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="p-6 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
        <h3 className="font-display font-semibold text-lg mb-6">Estimated vs logged time</h3>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={[
            { name: "Estimated", value: (data.total_estimate_minutes / 60).toFixed(1) },
            { name: "Logged", value: (data.total_logged_minutes / 60).toFixed(1) },
          ]}>
            <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#64748B" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
            <Bar dataKey="value" fill="#4F46E5" radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>
      </div>
    </>
  );
}

// Report tables under the charts (Analytics only): the same tables the CSV and PDF exports carry.
function ReportTables({ report, ownOnly }) {
  return (
    <div className="space-y-6" data-testid="report-tables">
      {report.map((r) => (
        <Card key={r.key} className="p-6 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]" data-testid={`report-${r.key}`}>
          <h3 className="font-display font-semibold text-lg">{r.title}</h3>
          {ownOnly && (r.key === "person" || r.key === "task") && <p className="text-xs text-slate-500 mt-1">Your logged time only.</p>}
          {r.rows.length === 0 ? <p className="text-sm text-slate-400 mt-4">Nothing in this period.</p> : (
            <div className="overflow-x-auto mt-4 max-h-96 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wider text-slate-500 sticky top-0 bg-card">
                  <tr>{r.header.map((h, i) => <th key={h} className={`py-2 pr-4 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {r.rows.map((row, k) => (
                    <tr key={k}>{row.map((c, i) => <td key={i} className={`py-2 pr-4 ${i ? "text-right tabular-nums text-slate-600 whitespace-nowrap" : "text-slate-800"}`}>{c}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

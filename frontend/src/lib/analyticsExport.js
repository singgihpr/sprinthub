import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import html2canvas from "html2canvas";
import { assigneesOf } from "@/lib/tasks";

import { statusMeta, isDone } from "@/lib/tasks";

const fmtHours = (mins) => (mins / 60).toFixed(2);

function buildSummaryRows(data) {
  return [
    ["Total Tasks", String(data.total_tasks)],
    ["Completed", String(data.completed_tasks)],
    ["Completion Rate", `${data.completion_rate.toFixed(0)}%`],
    ["Overdue", String(data.overdue_tasks ?? 0)],
    ["Hours Logged", fmtHours(data.total_logged_minutes)],
    ["Hours Estimated", fmtHours(data.total_estimate_minutes)],
  ];
}

function buildStatusRows(data) {
  return Object.entries(data.by_status).map(([k, v]) => [data.statuses?.[k]?.label || k, String(v)]);
}

function buildDailyRows(data) {
  return data.time_series.map((t, i) => [t.date, String(t.minutes), String(data.completed_series[i]?.completed || 0)]);
}

function buildTaskRows({ tasks, projectMap, memberMap }) {
  return tasks.map((t) => {
    const proj = projectMap[t.project_id];
    const names = assigneesOf(t).map((id) => memberMap[id]?.name || memberMap[id]?.email).filter(Boolean);
    return [
      t.title,
      proj ? proj.name : "—",
      statusMeta(t, projectMap).label,
      names.length ? names.join(", ") : "Unassigned",
      fmtHours(t.logged_minutes || 0),
    ];
  });
}

const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "0%");
const person = (m) => m?.name || m?.email || "A former member";

// Report tables for a period: time per person and per task (from timesheet entries),
// task counts per assignee and sprint progress (from the tasks in scope).
// Each table is { title, header, rows } so the page, CSV and PDF show the same thing.
export function buildReport({ entries = [], tasks = [], sprints = [], projectMap, memberMap, end }) {
  const total = entries.reduce((n, e) => n + e.minutes, 0);
  const asOf = [end, new Date().toLocaleDateString("en-CA")].sort()[0];

  const perPerson = {};
  for (const e of entries) {
    const p = (perPerson[e.user_id] ||= { minutes: 0, tasks: new Set() });
    p.minutes += e.minutes; p.tasks.add(e.task_id);
  }
  const byPerson = Object.entries(perPerson).sort((a, b) => b[1].minutes - a[1].minutes)
    .map(([id, p]) => [person(memberMap[id]), fmtHours(p.minutes), pct(p.minutes, total), String(p.tasks.size)]);

  const taskMap = Object.fromEntries(tasks.map((t) => [t.task_id, t]));
  const perTask = {};
  for (const e of entries) {
    const x = (perTask[e.task_id] ||= { minutes: 0, title: e.task_title, project_id: e.project_id });
    x.minutes += e.minutes;
  }
  const byTask = Object.entries(perTask).sort((a, b) => b[1].minutes - a[1].minutes).map(([id, x]) => {
    const t = taskMap[id];
    return [x.title, projectMap[x.project_id]?.name || "—", t ? statusMeta(t, projectMap).label : "—",
      t?.estimate_hours ? String(t.estimate_hours) : "—", fmtHours(x.minutes), t ? fmtHours(t.logged_minutes || 0) : "—"];
  });

  const perAssignee = {};
  for (const t of tasks) {
    const ids = assigneesOf(t);
    for (const id of ids.length ? ids : ["__none__"]) {
      const a = (perAssignee[id] ||= { total: 0, done: 0, overdue: 0 });
      a.total += 1;
      if (isDone(t)) a.done += 1;
      else if (t.due_date && t.due_date < asOf) a.overdue += 1;
    }
  }
  const byAssignee = Object.entries(perAssignee).sort((a, b) => b[1].total - a[1].total).map(([id, a]) =>
    [id === "__none__" ? "Unassigned" : person(memberMap[id]), String(a.total), String(a.done), String(a.total - a.done), String(a.overdue)]);

  const sprintRows = sprints.map((sp) => {
    const st = tasks.filter((t) => t.sprint_id === sp.sprint_id);
    const done = st.filter(isDone);
    const pts = (list) => list.reduce((n, t) => n + (t.points || 0), 0);
    return [sp.name, projectMap[sp.project_id]?.name || "—", `${sp.start_date || "?"} – ${sp.end_date || "?"}`, sp.status || "—",
      `${done.length}/${st.length}`, pct(done.length, st.length), `${pts(done)}/${pts(st)}`];
  }).filter((r) => r[4] !== "0/0");

  const overdueRows = tasks.filter((t) => !isDone(t) && t.due_date && t.due_date < asOf)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .map((t) => [t.title, projectMap[t.project_id]?.name || "—", t.due_date,
      assigneesOf(t).map((id) => person(memberMap[id])).join(", ") || "Unassigned", statusMeta(t, projectMap).label]);

  return [
    { key: "person", title: "Time by person", header: ["Person", "Hours", "Share", "Tasks"], rows: byPerson },
    { key: "task", title: "Time by task", header: ["Task", "Project", "Status", "Estimate (h)", "Hours in period", "Hours all time"], rows: byTask },
    { key: "assignee", title: "Tasks by assignee", header: ["Assignee", "Tasks", "Done", "Open", "Overdue"], rows: byAssignee },
    { key: "sprint", title: "Sprints", header: ["Sprint", "Project", "Dates", "Status", "Tasks done", "Progress", "Points done"], rows: sprintRows },
    { key: "overdue", title: "Overdue tasks", header: ["Task", "Project", "Due", "Assignees", "Status"], rows: overdueRows },
  ];
}

export function csvEscape(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsvSection(title, header, rows) {
  const lines = [title, header.map(csvEscape).join(",")];
  rows.forEach((r) => lines.push(r.map(csvEscape).join(",")));
  return lines.join("\n");
}

export function exportCSV({ orgName, range, data, tasks, projectMap, memberMap, project, report = [], entries = [] }) {
  const parts = [
    `${project ? "Project Report" : "Analytics Report"},${csvEscape(orgName)}`,
    ...(project ? [`Project,${csvEscape(project.name)}`] : []),
    `Period,${range.start} to ${range.end}`,
    "",
    toCsvSection("Summary", ["Metric", "Value"], buildSummaryRows(data)),
    "",
    toCsvSection("Status Breakdown", ["Status", "Count"], buildStatusRows(data)),
    "",
    toCsvSection("Daily", ["Date", "Minutes Logged", "Tasks Completed"], buildDailyRows(data)),
    "",
    toCsvSection("Tasks", ["Title", "Project", "Status", "Assignee", "Hours Logged"], buildTaskRows({ tasks, projectMap, memberMap })),
    ...report.flatMap((r) => ["", toCsvSection(r.title, r.header, r.rows)]),
    "",
    toCsvSection("Timesheet entries", ["Date", "Person", "Project", "Task", "Hours", "Note"], entries.map((e) =>
      [e.date, person(memberMap[e.user_id]), projectMap[e.project_id]?.name || "", e.task_title, fmtHours(e.minutes), e.note || ""])),
  ];
  const blob = new Blob(["\ufeff" + parts.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileStem(project)}_${range.start}_${range.end}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const fileStem = (project) => (project ? `report_${(project.key || project.name).replace(/[^\w-]+/g, "_")}` : "analytics");

export async function exportPDF({ orgName, range, data, tasks, projectMap, memberMap, chartsEl, project, report = [] }) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 40;
  let y = margin;

  doc.setFontSize(18);
  doc.setTextColor(30, 41, 59);
  doc.text(project ? `Project Report: ${project.name}` : "Analytics Report", margin, y);
  y += 20;
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text(orgName, margin, y);
  y += 15;
  doc.text(`Period: ${range.start}  to  ${range.end}`, margin, y);
  y += 18;

  autoTable(doc, {
    startY: y,
    head: [["Metric", "Value"]],
    body: buildSummaryRows(data),
    theme: "grid",
    headStyles: { fillColor: [79, 70, 229] },
    styles: { fontSize: 9 },
    margin: { left: margin, right: margin },
  });
  y = doc.lastAutoTable.finalY + 20;

  if (chartsEl) {
    try {
      const canvas = await html2canvas(chartsEl, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
      const imgW = pageW - margin * 2;
      const imgH = (canvas.height * imgW) / canvas.width;
      if (y + imgH > doc.internal.pageSize.getHeight() - margin) {
        doc.addPage();
        y = margin;
      }
      doc.addImage(canvas.toDataURL("image/png"), "PNG", margin, y, imgW, imgH);
      y += imgH + 20;
    } catch (e) {
      // charts optional — continue without image
    }
  }

  autoTable(doc, {
    startY: y,
    head: [["Status", "Count"]],
    body: buildStatusRows(data),
    theme: "grid",
    headStyles: { fillColor: [79, 70, 229] },
    styles: { fontSize: 9 },
    margin: { left: margin, right: margin },
  });
  y = doc.lastAutoTable.finalY + 20;

  for (const r of report) {
    if (!r.rows.length) continue;
    doc.setFontSize(12);
    doc.setTextColor(30, 41, 59);
    if (y > doc.internal.pageSize.getHeight() - 80) { doc.addPage(); y = margin; }
    doc.text(r.title, margin, y);
    autoTable(doc, {
      startY: y + 8,
      head: [r.header],
      body: r.rows,
      theme: "striped",
      headStyles: { fillColor: [79, 70, 229] },
      styles: { fontSize: 8, cellPadding: 3 },
      margin: { left: margin, right: margin },
    });
    y = doc.lastAutoTable.finalY + 24;
  }

  autoTable(doc, {
    startY: y,
    head: [["Date", "Minutes Logged", "Tasks Completed"]],
    body: buildDailyRows(data),
    theme: "striped",
    headStyles: { fillColor: [79, 70, 229] },
    styles: { fontSize: 8 },
    margin: { left: margin, right: margin },
  });
  y = doc.lastAutoTable.finalY + 20;

  autoTable(doc, {
    startY: y,
    head: [["Title", "Project", "Status", "Assignee", "Hours"]],
    body: buildTaskRows({ tasks, projectMap, memberMap }),
    theme: "striped",
    headStyles: { fillColor: [79, 70, 229] },
    styles: { fontSize: 8, cellPadding: 3 },
    columnStyles: { 0: { cellWidth: 180 } },
    margin: { left: margin, right: margin },
  });

  doc.save(`${fileStem(project)}_${range.start}_${range.end}.pdf`);
}

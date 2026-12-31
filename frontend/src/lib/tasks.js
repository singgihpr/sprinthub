// Shared task helpers for the views, the detail panel and notifications.

// Statuses a project has until it defines its own (same as the backend).
export const DEFAULT_STATUSES = [
  { key: "todo", label: "To Do", color: "#94A3B8", category: "todo" },
  { key: "in_progress", label: "In Progress", color: "#3B82F6", category: "active" },
  { key: "review", label: "In Review", color: "#F59E0B", category: "active" },
  { key: "done", label: "Done", color: "#10B981", category: "done" },
];
export const CATEGORY_ORDER = ["todo", "active", "done"];
export const CATEGORY_LABEL = { todo: "Not started", active: "Active", done: "Done" };
const BUILTIN = Object.fromEntries(DEFAULT_STATUSES.map((s) => [s.key, s]));

export const statusesOf = (project) => (project?.statuses?.length ? project.statuses : DEFAULT_STATUSES);
export const categoryOf = (t) => t.status_category || BUILTIN[t.status]?.category || "todo";
export const isDone = (t) => categoryOf(t) === "done";

// All statuses used by these projects, ordered Not started → Active → Done, one entry per key.
export function unionStatuses(projects) {
  const seen = new Map();
  for (const p of projects.length ? projects : [null]) for (const s of statusesOf(p)) if (!seen.has(s.key)) seen.set(s.key, s);
  return [...seen.values()].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category));
}
// The List shows Done first, then Active, then Not started; workflow order within each.
export const listOrder = (statuses) => ["done", "active", "todo"].flatMap((c) => statuses.filter((s) => s.category === c));
export const STATUS_COLORS = ["#6366F1", "#EC4899", "#14B8A6", "#F97316", "#8B5CF6", "#06B6D4", "#84CC16", "#EF4444", "#EAB308", "#94A3B8", "#3B82F6", "#F59E0B", "#10B981"];
// Dark or white text, whichever reads better on this #rrggbb background.
export const textOn = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? "#0F172A" : "#FFFFFF";
};
// Label and color of a task's status, from its project.
export const statusMeta = (t, projectMap = {}) =>
  statusesOf(projectMap[t.project_id]).find((s) => s.key === t.status) || BUILTIN[t.status] || { key: t.status, label: t.status, color: "#94A3B8", category: categoryOf(t) };
// First status of a category in a project (used to tick a subtask done, or reopen it).
export const firstStatus = (project, category) => statusesOf(project).find((s) => s.category === category) || statusesOf(project)[0];
// Status of a task moved to another project: the same one if it exists there, else the first of its category (same as the backend).
export const statusInProject = (project, t) => statusesOf(project).find((s) => s.key === t.status) || firstStatus(project, categoryOf(t));
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Tasks made before multi-assignee only have assignee_id.
export const assigneesOf = (t) => t.assignee_ids ?? (t.assignee_id ? [t.assignee_id] : []);

export const initials = (m) => (m?.name || m?.email || "?").slice(0, 2).toUpperCase();
export const personName = (m) => m?.name || m?.email || "a former member";

// A task has a main project (statuses, custom fields, sprints, number) and can show in others too.
export const extraProjectsOf = (t) => t.extra_project_ids || [];
export const inProject = (t, projectId) => t.project_id === projectId || extraProjectsOf(t).includes(projectId);
// Projects by id. A task open through an extra project brings its main one along as home_project
// when the user has no access to that; it is not in `projects`, so it never shows as a choice.
export const projectMapOf = (projects, tasks = []) => Object.fromEntries(
  [...tasks.filter((t) => t.home_project).map((t) => t.home_project), ...projects].map((p) => [p.project_id, p]));

// "WEB-12": the project key and the task's number in that project.
export const taskKey = (t, projectMap) => {
  const key = projectMap?.[t?.project_id]?.key;
  return key && t?.number ? `${key}-${t.number}` : "";
};

const TAG_COLORS = [
  "bg-sky-100 text-sky-800", "bg-violet-100 text-violet-800", "bg-emerald-100 text-emerald-800",
  "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-800", "bg-teal-100 text-teal-800",
  "bg-fuchsia-100 text-fuchsia-800", "bg-lime-100 text-lime-800",
];
// The same tag always gets the same color.
export const tagColor = (tag) => {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
};

const FIELD_LABEL = {
  status: "status", points: "sprint points", priority: "priority", type: "type", sprint_id: "sprint", project_id: "project",
  start_date: "start date", due_date: "due date", estimate_hours: "estimate",
};

// One readable phrase per activity entry: "changed status from To Do to Done".
// maps = { memberMap, sprintMap, projectMap }, all optional.
export function describeActivity(a, maps = {}) {
  const { memberMap = {}, sprintMap = {}, projectMap = {}, statusMap = {} } = maps;
  const q = (x) => `“${x}”`;
  const val = (f, v) => {
    if (v === null || v === undefined || v === "") return { sprint_id: "Backlog" }[f] || "none";
    if (f === "status") return statusMap[v]?.label || BUILTIN[v]?.label || v;
    if (f === "points") return `${v} pts`;
    if (f === "priority" || f === "type") return cap(String(v));
    if (f === "sprint_id") return sprintMap[v]?.name || "another sprint";
    if (f === "project_id") return projectMap[v]?.name || "another project";
    if (f === "estimate_hours") return `${v}h`;
    return String(v);
  };
  const listDiff = (oldL, newL, fmt) => {
    const added = (newL || []).filter((x) => !(oldL || []).includes(x)).map(fmt);
    const removed = (oldL || []).filter((x) => !(newL || []).includes(x)).map(fmt);
    return [added.length && `added ${added.join(", ")}`, removed.length && `removed ${removed.join(", ")}`]
      .filter(Boolean).join(" and ");
  };
  switch (a.action) {
    case "created": return "created this task";
    case "due_soon": return `Due ${a.when} (${a.due})`;
    case "overdue": return `Overdue since ${a.due}`;
    case "time_logged": return `logged ${fmtDuration(a.minutes)} on ${a.date}${a.text && a.text !== "Timer" ? ` (${q(a.text)})` : a.text === "Timer" ? " with the timer" : ""}`;
    case "timer_stopped": return `finished this task, so your timer stopped. ${fmtDuration(a.minutes)} saved`;
    case "timer_auto_stopped": return `Your timer reached the ${TIMER_MAX / 3600}-hour limit and stopped. ${fmtDuration(a.minutes)} saved: check that time in the task`;
    case "timer_reminder": return "asked if you are still working on this. Your timer is still running";
    case "time_deleted": return `deleted ${fmtDuration(a.minutes)} logged on ${a.date}${a.owner_id && a.owner_id !== a.user_id ? ` by ${personName(memberMap[a.owner_id])}` : ""}`;
    case "time_updated": {
      const parts = Object.keys(a.new || {}).map((k) => k === "minutes" ? `time from ${fmtDuration(a.old[k])} to ${fmtDuration(a.new[k])}`
        : k === "date" ? `date from ${a.old[k]} to ${a.new[k]}` : `note to ${q(a.new[k])}`);
      return `changed a time entry${a.owner_id && a.owner_id !== a.user_id ? ` of ${personName(memberMap[a.owner_id])}` : ""}: ${parts.join(", ")}`;
    }
    case "deleted": return a.count ? `deleted this task and its ${a.count} subtask${a.count > 1 ? "s" : ""}` : "deleted this task";
    case "linked": return `linked ${a.kind === "pr" ? "a pull/merge request" : `a ${a.kind}`} ${q(a.text)}`;
    case "imported": return `imported ${a.text} tasks from ${{ excel: "Excel/CSV", jira: "Jira", clickup: "ClickUp", trello: "Trello" }[a.source] || a.source}`;
    case "doc_created": return `created doc ${q(a.doc_title)}`;
    case "doc_updated": return `edited doc ${q(a.doc_title)}`;
    case "doc_restored": return `restored an older version of doc ${q(a.doc_title)}`;
    case "doc_deleted": return `deleted doc ${q(a.doc_title)}`;
    case "member_added": return `added ${q(a.text)} to the workspace`;
    case "member_removed": return `removed ${q(a.text)} from the workspace`;
    case "project_deleted": return `deleted project ${q(a.project_name)} and its ${a.count} task${a.count === 1 ? "" : "s"}`;
    case "duplicated": return `duplicated ${q(a.text)} into this task`;
    case "commented": return `commented: ${q(a.text)}`;
    case "replied": return `replied: ${q(a.text)}`;
    case "comment_assigned": return `assigned you a comment: ${q(a.text)}`;
    case "waiting_on_added": return `marked this task as waiting on ${q(a.text)}`;
    case "waiting_on_removed": return `removed the wait on ${q(a.text)}`;
    case "blocking_added": return `marked this task as blocking ${q(a.text)}`;
    case "subtask_added": return `added subtask ${q(a.text)}`;
    case "attachment_added": return `attached ${q(a.text)}`;
    case "attachment_removed": return `removed attachment ${q(a.text)}`;
    case "custom_field_updated": return a.new === null || a.new === undefined ? `cleared ${a.text}` : `set ${a.text} to ${q(a.new === true ? "yes" : a.new === false ? "no" : a.new)}`;
    case "checklist_added": return `added checklist item ${q(a.text)}`;
    case "checklist_removed": return `removed checklist item ${q(a.text)}`;
    case "checklist_checked": return `completed ${q(a.text)}`;
    case "checklist_unchecked": return `reopened ${q(a.text)}`;
    case "updated":
      if (a.field === "description") return "updated the description";
      if (a.field === "title") return `renamed the task to ${q(a.new)}`;
      if (a.field === "assignee_ids") return `${listDiff(a.old, a.new, (id) => personName(memberMap[id]))} as assignee`;
      if (a.field === "extra_project_ids") return `${listDiff(a.old, a.new, (id) => projectMap[id]?.name || "another project")} as additional project`;
      if (a.field === "tags") return `${listDiff(a.old, a.new, (x) => `#${x}`)} tag`;
      return `changed ${FIELD_LABEL[a.field] || a.field} from ${val(a.field, a.old)} to ${val(a.field, a.new)}`;
    default: return a.action;
  }
}

// "1h 30m", "1.5h", "90m", "90" or "1:30" to minutes; null when it cannot be read.
export function parseDuration(text) {
  const s = String(text || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  let m = s.match(/^(\d+):([0-5]?\d)$/);
  if (m) return +m[1] * 60 + +m[2] || null;
  if (/^\d+$/.test(s)) return +s || null;
  m = s.match(/^(?:(\d+(?:[.,]\d+)?)(?:h|j|jam))?(?:(\d+)(?:m|min|menit))?$/);
  if (!m || (!m[1] && !m[2])) return null;
  return Math.round(parseFloat((m[1] || "0").replace(",", ".")) * 60 + +(m[2] || 0)) || null;
}

export const fmtDuration = (m) => `${Math.floor((m || 0) / 60)}h ${(m || 0) % 60}m`;

// Estimates are kept in hours, so a plain number is hours here; otherwise as parseDuration. "" is 0, null = not understood.
export function parseEstimate(text) {
  const s = text.trim().replace(",", ".");
  if (/^\d*\.?\d*$/.test(s) && s !== ".") return Math.round(Number(s) * 100) / 100;
  const min = parseDuration(s);
  return min === null ? null : Math.round((min / 60) * 100) / 100;
}
// 1.5 to "1h 30m", 4 to "4h", 0 to "".
export function fmtEstimate(hours) {
  const min = Math.round((hours || 0) * 60);
  return [min >= 60 && `${Math.floor(min / 60)}h`, min % 60 && `${min % 60}m`].filter(Boolean).join(" ");
}

// Today in the browser's time zone, as YYYY-MM-DD.
export const todayISO = () => new Date().toLocaleDateString("en-CA");

// Timer limits in seconds; backend/server.py enforces the first and the last.
export const TIMER_ASK = 2 * 3600;    // ask "still working?" this long after the start or the last yes
export const TIMER_ALERT = 5 * 3600;  // red in Team Activity
export const TIMER_MAX = 6 * 3600;    // the server stops the timer

// Toast after starting a timer that replaced one still running.
export const timerSwitchedMessage = (data) =>
  data?.stopped ? `Timer started. ${Math.floor(data.stopped.minutes / 60)}h ${data.stopped.minutes % 60}m from the previous timer was saved.` : "Timer started";

// A task is blocked while any task it waits on is not done.
export const blockersOf = (t, taskMap) => (t.blocked_by || []).map((id) => taskMap[id]).filter((x) => x && !isDone(x));

// Tasks this one waits on that are due after it starts (starting the same day is fine).
// ISO dates compare correctly as strings. A task without a start date uses its due date.
export const scheduleClashesOf = (t, taskMap) => {
  const start = t.start_date || t.due_date;
  if (!start || isDone(t)) return [];
  return (t.blocked_by || []).map((id) => taskMap[id])
    .filter((d) => d && !isDone(d) && d.due_date && start < d.due_date);
};

// New dates that start the task when its last clashing dependency is due, keeping its length.
export function shiftAfter(t, clashes) {
  const start = clashes.map((d) => d.due_date).sort().pop();
  if (!t.start_date) return { start_date: t.start_date ?? null, due_date: start };
  if (!t.due_date) return { start_date: start, due_date: null };
  const day = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const due = new Date(day(start) + (day(t.due_date) - day(t.start_date))).toISOString().slice(0, 10);
  return { start_date: start, due_date: due };
}

// Descriptions written before rich text are plain text: show them as paragraphs.
export function toHtml(text) {
  if (!text) return "";
  if (/^\s*<(p|h[1-6]|ul|ol|blockquote|pre|div)[\s>]/i.test(text)) return text;
  const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
}

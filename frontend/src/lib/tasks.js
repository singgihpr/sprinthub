// Shared task helpers for the views, the detail panel and notifications.

export const STATUS = [
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "review", label: "In Review" },
  { value: "done", label: "Done" },
];
export const STATUS_LABEL = Object.fromEntries(STATUS.map((s) => [s.value, s.label]));
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Tasks made before multi-assignee only have assignee_id.
export const assigneesOf = (t) => t.assignee_ids ?? (t.assignee_id ? [t.assignee_id] : []);

export const initials = (m) => (m?.name || m?.email || "?").slice(0, 2).toUpperCase();
export const personName = (m) => m?.name || m?.email || "a former member";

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
  status: "status", priority: "priority", type: "type", sprint_id: "sprint", project_id: "project",
  start_date: "start date", due_date: "due date", estimate_hours: "estimate",
};

// One readable phrase per activity entry: "changed status from To Do to Done".
// maps = { memberMap, sprintMap, projectMap }, all optional.
export function describeActivity(a, maps = {}) {
  const { memberMap = {}, sprintMap = {}, projectMap = {} } = maps;
  const q = (x) => `“${x}”`;
  const val = (f, v) => {
    if (v === null || v === undefined || v === "") return { sprint_id: "Backlog" }[f] || "none";
    if (f === "status") return STATUS_LABEL[v] || v;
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
    case "duplicated": return `duplicated ${q(a.text)} into this task`;
    case "commented": return `commented: ${q(a.text)}`;
    case "replied": return `replied: ${q(a.text)}`;
    case "comment_assigned": return `assigned you a comment: ${q(a.text)}`;
    case "waiting_on_added": return `marked this task as waiting on ${q(a.text)}`;
    case "waiting_on_removed": return `removed the wait on ${q(a.text)}`;
    case "blocking_added": return `marked this task as blocking ${q(a.text)}`;
    case "subtask_added": return `added subtask ${q(a.text)}`;
    case "checklist_added": return `added checklist item ${q(a.text)}`;
    case "checklist_removed": return `removed checklist item ${q(a.text)}`;
    case "checklist_checked": return `completed ${q(a.text)}`;
    case "checklist_unchecked": return `reopened ${q(a.text)}`;
    case "updated":
      if (a.field === "description") return "updated the description";
      if (a.field === "title") return `renamed the task to ${q(a.new)}`;
      if (a.field === "assignee_ids") return `${listDiff(a.old, a.new, (id) => personName(memberMap[id]))} as assignee`;
      if (a.field === "tags") return `${listDiff(a.old, a.new, (x) => `#${x}`)} tag`;
      return `changed ${FIELD_LABEL[a.field] || a.field} from ${val(a.field, a.old)} to ${val(a.field, a.new)}`;
    default: return a.action;
  }
}

// A task is blocked while any task it waits on is not done.
export const blockersOf = (t, taskMap) => (t.blocked_by || []).map((id) => taskMap[id]).filter((x) => x && x.status !== "done");

// Descriptions written before rich text are plain text: show them as paragraphs.
export function toHtml(text) {
  if (!text) return "";
  if (/^\s*<(p|h[1-6]|ul|ol|blockquote|pre|div)[\s>]/i.test(text)) return text;
  const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
}

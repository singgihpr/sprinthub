import React, { useMemo } from "react";

import { statusMeta, isDone } from "@/lib/tasks";

function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}

const ROW = 40;   // row height in px
const DAY = 40;   // day width in px
const LABEL = 240; // task-name column width in px

export default function GanttView({ tasks, projects = [], onEdit }) {
  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
  const withDates = tasks.filter((t) => t.start_date && t.due_date);
  const rowOf = Object.fromEntries(withDates.map((t, i) => [t.task_id, i]));

  const { start, end, days } = useMemo(() => {
    if (withDates.length === 0) {
      const now = new Date();
      const s = new Date(now); s.setDate(s.getDate() - 3);
      const e = new Date(now); e.setDate(e.getDate() + 14);
      return { start: s, end: e, days: 17 };
    }
    const s = new Date(Math.min(...withDates.map((t) => new Date(t.start_date))));
    const e = new Date(Math.max(...withDates.map((t) => new Date(t.due_date))));
    s.setDate(s.getDate() - 1);
    e.setDate(e.getDate() + 1);
    return { start: s, end: e, days: daysBetween(s, e) + 1 };
  }, [tasks]);

  const dayList = Array.from({ length: days }, (_, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i);
    return d;
  });

  return (
    <div className="bg-card border border-slate-200 rounded-lg overflow-hidden shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
      <div className="overflow-x-auto">
        <div style={{ minWidth: `${240 + days * 40}px` }}>
          {/* Header */}
          <div className="flex bg-slate-50 border-b border-slate-200 sticky top-0">
            <div className="w-60 shrink-0 px-4 py-3 text-xs uppercase tracking-wider text-slate-500 font-medium">Task</div>
            <div className="flex">
              {dayList.map((d, i) => (
                <div key={i} className={`w-10 py-3 text-center text-[10px] border-l border-slate-100 ${d.getDay() === 0 || d.getDay() === 6 ? "bg-slate-50" : ""}`}>
                  <div className="text-slate-500 uppercase">{d.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2)}</div>
                  <div className="text-slate-800 font-medium">{d.getDate()}</div>
                </div>
              ))}
            </div>
          </div>
          {/* Rows, with dependency arrows drawn over them */}
          <div className="relative">
          <svg className="absolute inset-0 pointer-events-none" width={LABEL + days * DAY} height={withDates.length * ROW} aria-hidden="true">
            <defs>
              <marker id="gantt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#64748B" />
              </marker>
              <marker id="gantt-arrow-clash" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#DC2626" />
              </marker>
            </defs>
            {withDates.flatMap((t) => (t.blocked_by || []).filter((id) => id in rowOf).map((id) => {
              const from = withDates[rowOf[id]];
              const x1 = LABEL + (daysBetween(start, from.due_date) + 1) * DAY - 4;
              const y1 = rowOf[id] * ROW + ROW / 2;
              const x2 = LABEL + daysBetween(start, t.start_date) * DAY + 4;
              const y2 = rowOf[t.task_id] * ROW + ROW / 2;
              // Bars overlap: route around. Red only when it starts before the task it waits on is due.
              const overlap = x2 < x1 + 16;
              const clash = !isDone(t) && !isDone(from) && t.start_date < from.due_date;
              const gap = y2 > y1 ? ROW / 2 : -ROW / 2;
              const d = overlap
                ? `M${x1},${y1} h8 V${y1 + gap} H${x2 - 8} V${y2} H${x2}`
                : `M${x1},${y1} H${x1 + 8} V${y2} H${x2}`;
              return (
                <path key={`${id}-${t.task_id}`} d={d} fill="none" stroke={clash ? "#DC2626" : "#64748B"} strokeWidth="1.5"
                  markerEnd={clash ? "url(#gantt-arrow-clash)" : "url(#gantt-arrow)"} data-testid={`gantt-dep-${id}-${t.task_id}`}>
                  <title>{`${t.title} waits on ${from.title}${clash ? " but starts before it is due" : ""}`}</title>
                </path>
              );
            }))}
          </svg>
          {withDates.map((t) => {
            const offset = daysBetween(start, t.start_date);
            const len = Math.max(1, daysBetween(t.start_date, t.due_date) + 1);
            return (
              <div key={t.task_id} className="flex border-b border-slate-100 hover:bg-slate-50/50 group box-border" style={{ height: ROW }} data-testid={`gantt-row-${t.task_id}`}>
                <div className="w-60 shrink-0 px-4 py-2.5 text-sm font-medium text-slate-800 truncate">{t.title}</div>
                <div className="flex-1 relative">
                  <div className="absolute inset-0 flex pointer-events-none">
                    {dayList.map((d, i) => (
                      <div key={i} className={`w-10 border-l border-slate-100 ${d.getDay() === 0 || d.getDay() === 6 ? "bg-slate-50/50" : ""}`} />
                    ))}
                  </div>
                  <div
                    onClick={() => onEdit(t)}
                    className="absolute top-2 h-6 rounded-md cursor-pointer shadow-sm transition-transform hover:-translate-y-0.5 flex items-center px-2 text-[11px] font-medium text-white overflow-hidden"
                    style={{ left: offset * 40 + 4, width: len * 40 - 8, background: statusMeta(t, projectMap).color }}
                    data-testid={`gantt-bar-${t.task_id}`}
                  >
                    {t.title}
                  </div>
                </div>
              </div>
            );
          })}
          </div>
          {withDates.length === 0 && (
            <div className="p-12 text-center text-slate-500 text-sm">No tasks with dates. Add start & due dates to see them here.</div>
          )}
        </div>
      </div>
    </div>
  );
}

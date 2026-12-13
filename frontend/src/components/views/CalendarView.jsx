import React, { useState, useMemo } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Button } from "@/components/ui/button";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";

import { statusMeta } from "@/lib/tasks";

// Dates as YYYY-MM-DD in the browser's time zone (toISOString would shift them to UTC).
const isoDay = (d) => d.toLocaleDateString("en-CA");
const shiftDay = (iso, days) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + days); return isoDay(d); };
const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);

export default function CalendarView({ tasks, projects = [], onEdit, reload }) {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const [dropDay, setDropDay] = useState(null);
  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
  const [cursor, setCursor] = useState(new Date());
  const year = cursor.getFullYear();
  const month = cursor.getMonth();

  const cells = useMemo(() => {
    const first = new Date(year, month, 1);
    const start = new Date(first);
    start.setDate(start.getDate() - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [year, month]);

  const tasksByDate = useMemo(() => {
    const map = {};
    for (const t of tasks) {
      if (!t.due_date) continue;
      const key = t.due_date;
      (map[key] = map[key] || []).push(t);
    }
    return map;
  }, [tasks]);

  // Dropping a task on a day moves its due date there; a start date moves by the same number of days.
  const moveTo = async (taskId, day) => {
    const t = tasks.find((x) => x.task_id === taskId);
    if (!t || t.due_date === day) return;
    const diff = dayDiff(t.due_date, day);
    const body = { due_date: day };
    if (t.start_date) body.start_date = shiftDay(t.start_date, diff);
    try {
      await api.patch(`/orgs/${currentOrg.org_id}/tasks/${t.task_id}`, body);
      toast.success(`“${t.title}” is now due ${day}`);
      reload?.();
    } catch {
      toast.error("Could not move the task");
    }
  };

  const monthLabel = cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const today = new Date().toDateString();

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
        <h3 className="font-display text-lg font-semibold">{monthLabel}</h3>
        <div className="flex gap-1">
          <Button variant="outline" size="sm" onClick={() => setCursor(new Date(year, month - 1, 1))} data-testid="cal-prev"><CaretLeft size={14} /></Button>
          <Button variant="outline" size="sm" onClick={() => setCursor(new Date())} data-testid="cal-today">Today</Button>
          <Button variant="outline" size="sm" onClick={() => setCursor(new Date(year, month + 1, 1))} data-testid="cal-next"><CaretRight size={14} /></Button>
        </div>
      </div>
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="px-3 py-2 text-xs uppercase tracking-wider text-slate-500 font-medium text-center">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d, i) => {
          const inMonth = d.getMonth() === month;
          const iso = isoDay(d);
          const items = tasksByDate[iso] || [];
          const isToday = d.toDateString() === today;
          return (
            <div key={i} data-testid={`cal-day-${iso}`}
              className={`min-h-[110px] border-b border-r border-slate-100 p-2 ${dropDay === iso ? "bg-indigo-50 ring-2 ring-inset ring-indigo-300" : inMonth ? "bg-white" : "bg-slate-50/50"}`}
              onDragOver={canEdit ? (e) => { e.preventDefault(); setDropDay(iso); } : undefined}
              onDragLeave={() => setDropDay((x) => (x === iso ? null : x))}
              onDrop={canEdit ? (e) => { e.preventDefault(); setDropDay(null); moveTo(e.dataTransfer.getData("task_id"), iso); } : undefined}>
              <div className={`text-xs mb-1.5 inline-flex items-center justify-center rounded-full w-6 h-6 ${isToday ? "bg-indigo-600 text-white font-semibold" : inMonth ? "text-slate-700" : "text-slate-400"}`}>
                {d.getDate()}
              </div>
              <div className="space-y-1">
                {items.slice(0, 3).map((t) => (
                  <div
                    key={t.task_id}
                    onClick={() => onEdit(t)}
                    draggable={canEdit}
                    onDragStart={(e) => e.dataTransfer.setData("task_id", t.task_id)}
                    title={canEdit ? "Drag to another day to change the due date" : t.title}
                    className="text-[11px] px-1.5 py-0.5 rounded border border-slate-200 border-l-4 bg-white text-slate-700 cursor-pointer truncate"
                    style={{ borderLeftColor: statusMeta(t, projectMap).color }}
                    data-testid={`cal-event-${t.task_id}`}
                  >
                    {t.title}
                  </div>
                ))}
                {items.length > 3 && <div className="text-[10px] text-slate-400 px-1">+{items.length - 3} more</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import React, { useState } from "react";
import { toast } from "sonner";
import { CalendarBlank, Check, PencilSimple } from "@phosphor-icons/react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { fmtEstimate, parseEstimate } from "@/lib/tasks";

// Cells of the task List that are edited in place.

export const cellButton = "-mx-1.5 rounded-md px-1.5 py-1 text-left hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 data-[state=open]:bg-slate-100";

// Buttons that show on row hover float over the end of the cell, so they take no room while hidden.
// Touch screens have no hover: there they are always shown, in the text flow.
const hoverButton = "absolute top-1/2 -translate-y-1/2 bg-slate-50 opacity-0 focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100";

// The title opens the task; the pencil next to it renames it, and `actions` are more row buttons. Enter or leaving the field saves, Esc cancels.
export function TitleCell({ task, canEdit, onOpen, onSave, actions }) {
  const [draft, setDraft] = useState(null); // null = not renaming
  const commit = () => {
    const title = draft.trim();
    if (title && title !== task.title) onSave(title);
    setDraft(null);
  };
  if (draft !== null) {
    return (
      <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") setDraft(null);
        }}
        aria-label="Task title" data-testid={`rename-input-${task.task_id}`}
        className="w-full max-w-md rounded-md border border-indigo-300 bg-card px-2 py-1 text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-200" />
    );
  }
  return (
    <>
      <button type="button" onClick={onOpen} title={task.title} className="min-w-0 text-left hover:text-indigo-600 hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-sm" data-testid={`open-task-${task.task_id}`}>
        <span className="line-clamp-2 break-words">{task.title}</span>
      </button>
      <span className={`${hoverButton} right-1 z-[1] flex items-center gap-0.5 rounded-md pl-1.5`}>
        {canEdit && (
          <button type="button" onClick={() => setDraft(task.title)} title="Rename" aria-label={`Rename ${task.title}`} data-testid={`rename-task-${task.task_id}`}
            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600">
            <PencilSimple size={14} />
          </button>
        )}
        {actions}
      </span>
    </>
  );
}

// Pick one of a few options, e.g. status or priority. children = how the current value looks.
export function MenuCell({ label, value, options, onSave, children, ...props }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cellButton} aria-label={label} {...props}>{children}</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 min-w-44 overflow-y-auto">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} textValue={o.label} onSelect={() => o.value !== value && onSave(o.value)}>
            {o.render}
            {o.value === value && <Check size={14} className="ml-auto" aria-label="Current" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const iso = (d) => d.toLocaleDateString("en-CA"); // local yyyy-mm-dd
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

export function DateCell({ label, value, onSave, ...props }) {
  const [open, setOpen] = useState(false);
  const pick = (v) => { setOpen(false); if (v !== (value || null)) onSave(v); };
  const selected = value ? new Date(`${value.slice(0, 10)}T00:00:00`) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={`${cellButton} whitespace-nowrap`} aria-label={label} {...props}>
          {value || <CalendarBlank size={15} className="text-slate-400" />}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <div className="flex gap-1 border-b px-3 py-2 text-xs">
          {[["Today", inDays(0)], ["Tomorrow", inDays(1)], ["Next week", inDays(7)], ...(value ? [["Clear", null]] : [])].map(([text, v]) => (
            <button key={text} type="button" onClick={() => pick(v)} className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100">{text}</button>
          ))}
        </div>
        {/* Clicking the selected day again gives undefined: keep the date, "Clear" removes it. */}
        <Calendar mode="single" selected={selected} defaultMonth={selected} onSelect={(d) => (d ? pick(iso(d)) : setOpen(false))} />
      </PopoverContent>
    </Popover>
  );
}

// Estimate in hours, typed as "4", "1.5" or "1h 30m". Enter or leaving the field saves, Esc cancels, empty clears.
export function EstimateCell({ value, onSave, ...props }) {
  const shown = fmtEstimate(value);
  const commit = (e) => {
    const text = e.target.value.trim();
    if (text === shown) return;
    const hours = parseEstimate(text);
    if (hours === null) toast.error('Write the estimate in hours, like "4", "1.5" or "1h 30m"');
    if (hours === null || hours === (value || 0)) { e.target.value = shown; return; }
    onSave(hours);
  };
  return (
    <input key={shown} defaultValue={shown} placeholder="—" onBlur={commit} onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") e.currentTarget.value = shown;
        if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); }
      }}
      title='Estimate in hours, e.g. "4", "1.5" or "1h 30m"'
      className="-mx-1.5 w-[4.5rem] rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-600 placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-300 focus:bg-card focus:outline-none focus:ring-2 focus:ring-indigo-200"
      {...props} />
  );
}

// Holds the choices of a multi-select picker and saves them once, when it closes. Saving each tick
// could drop the row from the filtered list (e.g. "Assigned to me") before the user is done.
export function SaveOnClose({ value, onSave, children }) {
  const [draft, setDraft] = useState(null);
  return children({
    value: draft ?? value,
    onChange: setDraft,
    onOpenChange: (open) => {
      if (open || !draft) return;
      if (draft.length !== value.length || draft.some((x) => !value.includes(x))) onSave(draft);
      setDraft(null);
    },
  });
}

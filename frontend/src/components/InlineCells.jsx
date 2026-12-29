import React, { useState } from "react";
import { CalendarBlank, Check, PencilSimple } from "@phosphor-icons/react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";

// Cells of the task List that are edited in place.

export const cellButton = "-mx-1.5 rounded-md px-1.5 py-1 text-left hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 data-[state=open]:bg-slate-100";

// Buttons that show on row hover float over the end of the cell, so they take no room while hidden.
// Touch screens have no hover: there they are always shown, in the text flow.
export const hoverButton = "absolute top-1/2 -translate-y-1/2 bg-slate-50 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100";

// The title opens the task; the pencil next to it renames it. Enter or leaving the field saves, Esc cancels.
export function TitleCell({ task, canEdit, onOpen, onSave }) {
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
        className="w-[28rem] max-w-[70%] rounded-md border border-indigo-300 bg-card px-2 py-1 text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-200" />
    );
  }
  return (
    <>
      <button type="button" onClick={onOpen} className="text-left hover:text-indigo-600 hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-sm" data-testid={`open-task-${task.task_id}`}>
        {task.title}
      </button>
      {canEdit && (
        <button type="button" onClick={() => setDraft(task.title)} title="Rename" aria-label={`Rename ${task.title}`} data-testid={`rename-task-${task.task_id}`}
          className={`${hoverButton} ${task.tags?.length ? "right-1" : "right-14"} rounded p-1 align-middle text-slate-400 hover:bg-slate-100 hover:text-indigo-600`}>
          <PencilSimple size={13} />
        </button>
      )}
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

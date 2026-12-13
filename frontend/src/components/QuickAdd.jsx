import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { Plus } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { statusesOf } from "@/lib/tasks";

// The quick-add input that last created a task: after the list reloads, it gets focus back,
// so several tasks can be typed one after another.
let lastUsed = null;

// "+ Add task" in a List section or Board column: type a title, press Enter.
// newTask(status) returns the fields for the new task (project, assignees, sprint, tags) or null.
export default function QuickAdd({ id, status, newTask, onCreated, className = "" }) {
  const { currentOrg } = useOrg();
  const [open, setOpen] = useState(lastUsed === id);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    const fields = newTask(status);
    if (!fields?.project) { toast.error("Create a project first"); return; }
    if (status && !statusesOf(fields.project).some((x) => x.key === status)) {
      toast.error(`“${fields.project.name}” has no “${status}” status. Pick a project in the filter.`);
      return;
    }
    setBusy(true);
    try {
      const { project, ...rest } = fields;
      await api.post(`/orgs/${currentOrg.org_id}/tasks`, { ...rest, project_id: project.project_id, status, title: title.trim() });
      localStorage.setItem("quick_add_project", project.project_id);
      lastUsed = id;
      setTitle("");
      onCreated?.();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setBusy(false);
      setTimeout(() => input.current?.focus()); // disabling the input while saving dropped focus
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid={`quick-add-${id}`}
        className={`flex items-center gap-1.5 text-xs text-slate-500 hover:text-indigo-600 ${className}`}>
        <Plus size={14} /> Add task
      </button>
    );
  }
  return (
    <form onSubmit={submit} className={className}>
      <input ref={input} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy}
        onKeyDown={(e) => { if (e.key === "Escape") { setTitle(""); setOpen(false); lastUsed = null; } }}
        onBlur={() => { if (!title.trim() && !busy) { setOpen(false); if (lastUsed === id) lastUsed = null; } }}
        placeholder="Task title, then Enter" aria-label="New task title" data-testid={`quick-add-input-${id}`}
        className="w-full rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-200" />
    </form>
  );
}

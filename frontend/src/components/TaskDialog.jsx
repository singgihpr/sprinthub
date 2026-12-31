import React, { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import TaskComments from "@/components/TaskComments";
import { statusesOf, firstStatus, assigneesOf, extraProjectsOf } from "@/lib/tasks";
import ProjectPicker from "@/components/ProjectPicker";
import PeoplePicker from "@/components/PeoplePicker";

const PRIORITY = ["low", "medium", "high", "urgent"];
const TYPE = ["task", "routine", "bug", "story"];

export default function TaskDialog({ open, onOpenChange, task, projects, members, sprints, onSaved }) {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState("");
  const [form, setForm] = useState({
    title: "", description: "", status: "todo", priority: "medium", type: "task",
    project_id: "", extra_project_ids: [], assignee_ids: [], sprint_id: "", start_date: "", due_date: "", estimate_hours: 0, repeat: "none",
  });

  useEffect(() => {
    if (task) {
      setForm({
        title: task.title || "", description: task.description || "",
        status: task.status || "todo", priority: task.priority || "medium",
        type: task.type || "task", project_id: task.project_id || "", extra_project_ids: extraProjectsOf(task),
        assignee_ids: assigneesOf(task), sprint_id: task.sprint_id || "",
        start_date: task.start_date || "", due_date: task.due_date || "",
        estimate_hours: task.estimate_hours || 0, repeat: task.repeat || "none",
      });
    } else {
      setForm({
        title: "", description: "", status: firstStatus(projects?.[0], "todo").key, priority: "medium", type: "task",
        project_id: projects?.[0]?.project_id || "", extra_project_ids: [], assignee_ids: [], sprint_id: "",
        start_date: "", due_date: "", estimate_hours: 0, repeat: "none",
      });
    }
    setTemplateId("");
  }, [task, open, projects]);

  useEffect(() => {
    if (open && !task && currentOrg) {
      api.get(`/orgs/${currentOrg.org_id}/task-templates`).then(({ data }) => setTemplates(data)).catch(() => setTemplates([]));
    }
  }, [open, task, currentOrg]);

  // A template fills the form; its checklist, tags and subtasks are added on create.
  const pickTemplate = (id) => {
    setTemplateId(id);
    const tpl = templates.find((x) => x.template_id === id);
    if (tpl) {
      setForm((f) => ({ ...f, title: tpl.title, description: tpl.description, priority: tpl.priority, type: tpl.type, estimate_hours: tpl.estimate_hours }));
    }
  };
  const deleteTemplate = async () => {
    if (!templateId || !window.confirm("Delete this template?")) return;
    await api.delete(`/orgs/${currentOrg.org_id}/task-templates/${templateId}`);
    setTemplates(templates.filter((x) => x.template_id !== templateId));
    setTemplateId("");
  };

  const sprintOptions = [
    { value: "", label: "Backlog" },
    ...(sprints || []).filter((s) => s.project_id === form.project_id).map((s) => ({ value: s.sprint_id, label: s.name })),
  ];

  const save = async () => {
    if (!form.title || !form.project_id) return;
    const payload = {
      ...form,
      estimate_hours: parseFloat(form.estimate_hours) || 0,
      sprint_id: form.sprint_id || null,
      start_date: form.start_date || null,
      due_date: form.due_date || null,
    };
    try {
      if (task) {
        delete payload.repeat;
        await api.patch(`/orgs/${currentOrg.org_id}/tasks/${task.task_id}`, payload);
      } else {
        await api.post(`/orgs/${currentOrg.org_id}/tasks`, { ...payload, template_id: templateId || null });
      }
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail)); // keep the form open
      return;
    }
    onSaved?.();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle className="pr-6 leading-snug">{task ? task.title : "New task"}</DialogTitle></DialogHeader>
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          <fieldset disabled={!canEdit} className="space-y-4 min-w-0">
          {!task && templates.length > 0 && (
            <div>
              <Label>Template</Label>
              <div className="flex gap-2 mt-1.5">
                <Combobox value={templateId} onValueChange={pickTemplate} placeholder="Start from scratch"
                  options={[{ value: "", label: "Start from scratch" }, ...templates.map((x) => ({ value: x.template_id, label: x.name }))]}
                  data-testid="task-template-select" />
                {templateId && <Button type="button" variant="outline" onClick={deleteTemplate}>Delete</Button>}
              </div>
              {templateId && (() => {
                const tpl = templates.find((x) => x.template_id === templateId);
                const parts = [tpl?.checklist?.length && `${tpl.checklist.length} checklist items`, tpl?.subtasks?.length && `${tpl.subtasks.length} subtasks`, tpl?.tags?.length && `tags ${tpl.tags.map((x) => `#${x}`).join(" ")}`].filter(Boolean);
                return parts.length ? <p className="text-xs text-slate-500 mt-1.5">Also adds {parts.join(", ")}.</p> : null;
              })()}
            </div>
          )}
          <div>
            <Label>Title</Label>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="task-title-input" className="mt-1.5" />
          </div>
          <div>
            <Label>Description</Label>
            <Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1.5" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Project</Label>
              <Combobox value={form.project_id} onValueChange={(v) => setForm({ ...form, project_id: v, sprint_id: "", extra_project_ids: form.extra_project_ids.filter((id) => id !== v),
                  status: firstStatus(projects.find((p) => p.project_id === v), "todo").key })}
                placeholder="Select project"
                options={(projects || []).map((p) => ({ value: p.project_id, label: p.name }))}
                className="mt-1.5" data-testid="task-project-select" />
            </div>
            <div>
              <Label>Sprint</Label>
              <Combobox value={form.sprint_id} onValueChange={(v) => setForm({ ...form, sprint_id: v })}
                placeholder="Backlog" options={sprintOptions} className="mt-1.5" data-testid="task-sprint-select" />
            </div>
          </div>
          {projects?.length > 1 && (
            <div>
              <Label>Also in projects</Label>
              <div className="mt-1.5">
                <ProjectPicker value={form.extra_project_ids} onChange={(ids) => setForm({ ...form, extra_project_ids: ids })}
                  projects={projects.filter((p) => p.project_id !== form.project_id)} data-testid="task-extra-projects" />
              </div>
              <p className="mt-1 text-xs text-slate-500">The main project sets the task's statuses, sprint and number.</p>
            </div>
          )}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <Label>Status</Label>
              <Combobox value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}
                options={statusesOf(projects?.find((p) => p.project_id === form.project_id)).map((s) => ({ value: s.key, label: s.label }))} className="mt-1.5" />
            </div>
            <div>
              <Label>Priority</Label>
              <Combobox value={form.priority} onValueChange={(v) => setForm({ ...form, priority: v })}
                options={PRIORITY.map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) }))} className="mt-1.5" />
            </div>
            <div>
              <Label>Type</Label>
              <Combobox value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}
                options={TYPE.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))} className="mt-1.5" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Assignees</Label>
              <div className="mt-1.5">
                <PeoplePicker value={form.assignee_ids} onChange={(ids) => setForm({ ...form, assignee_ids: ids })}
                  members={members || []} placeholder="Unassigned" disabled={!canEdit} data-testid="task-assignees" />
              </div>
            </div>
            <div>
              <Label>Estimate (hours)</Label>
              <Input type="number" step="0.5" value={form.estimate_hours} onChange={(e) => setForm({ ...form, estimate_hours: e.target.value })} className="mt-1.5" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Start date</Label>
              <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className="mt-1.5" />
            </div>
            <div>
              <Label>Due date</Label>
              <Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className="mt-1.5" />
            </div>
          </div>
          {!task && (
            <div>
              <Label>Repeat</Label>
              <Combobox value={form.repeat} onValueChange={(v) => setForm({ ...form, repeat: v })}
                options={[
                  { value: "none", label: "Does not repeat" },
                  { value: "daily", label: "Daily" },
                  { value: "weekly", label: "Weekly" },
                  { value: "monthly", label: "Monthly" },
                ]}
                className="mt-1.5" data-testid="task-repeat-select" />
              {form.repeat !== "none" && (
                <p className="text-xs text-slate-500 mt-1.5">A new task will be created automatically each {form.repeat === "daily" ? "day" : form.repeat === "weekly" ? "week" : "month"}, based on the start date.</p>
              )}
            </div>
          )}
          </fieldset>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>{canEdit ? "Cancel" : "Close"}</Button>
            {canEdit && <Button className="bg-indigo-600 hover:bg-indigo-700" onClick={save} data-testid="task-save-btn">{task ? "Save changes" : "Create task"}</Button>}
          </div>
          {task && <TaskComments taskId={task.task_id} members={members || []} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

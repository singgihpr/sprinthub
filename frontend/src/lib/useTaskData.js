import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { extraProjectsOf, projectMapOf, statusesOf, statusInProject } from "@/lib/tasks";

// Tasks, projects, members and sprints of the current workspace, reloaded on "data-changed".
export default function useTaskData() {
  const { currentOrg } = useOrg();
  const [data, setData] = useState({ tasks: [], projects: [], members: [], sprints: [], loaded: false });

  const load = useCallback(async () => {
    if (!currentOrg) return;
    const base = `/orgs/${currentOrg.org_id}`;
    const [t, p, m, s] = await Promise.all([
      api.get(`${base}/tasks`), api.get(`${base}/projects`), api.get(`${base}/members`), api.get(`${base}/sprints`),
    ]);
    setData({ tasks: t.data, projects: p.data, members: m.data, sprints: s.data, loaded: true });
  }, [currentOrg]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener("data-changed", load);
    return () => window.removeEventListener("data-changed", load);
  }, [load]);

  // Change fields of one task: shown at once, then sent after earlier saves so they arrive in
  // order. The reload after the last save also undoes a change the server refused.
  const latestLoad = useRef(load);
  latestLoad.current = load;
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const saveTask = (task, fields) => {
    setData((d) => {
      const project = projectMapOf(d.projects, d.tasks)[task.project_id];
      const status = fields.status && statusesOf(project).find((s) => s.key === fields.status);
      let shown = status ? { ...fields, status_category: status.category } : fields;
      if (fields.project_id) { // the server also leaves the sprint and keeps or maps the status
        const moved = statusInProject(d.projects.find((p) => p.project_id === fields.project_id), task);
        shown = { extra_project_ids: extraProjectsOf(task).filter((id) => id !== fields.project_id), sprint_id: null, status: moved.key, status_category: moved.category, ...shown };
      }
      return { ...d, tasks: d.tasks.map((t) => (t.task_id === task.task_id ? { ...t, ...shown } : t)) };
    });
    pending.current += 1;
    queue.current = queue.current
      .then(() => api.patch(`/orgs/${currentOrg.org_id}/tasks/${task.task_id}`, fields))
      .catch((e) => toast.error(formatApiErrorDetail(e.response?.data?.detail)))
      .then(() => {
        pending.current -= 1;
        if (pending.current === 0) latestLoad.current().catch(() => {});
      });
  };

  return { ...data, load, saveTask };
}

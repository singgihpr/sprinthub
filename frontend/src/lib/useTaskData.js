import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";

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

  return { ...data, load };
}

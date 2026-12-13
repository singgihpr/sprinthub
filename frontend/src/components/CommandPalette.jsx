import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckSquare, FolderOpen, Rocket, User, Plus, House, ListChecks, Timer, ChartBar, ClockCounterClockwise, Tray, Question, Target, FileText, BookOpen, Trophy } from "@phosphor-icons/react";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { isDone, personName, taskKey } from "@/lib/tasks";

const PAGES = [
  { to: "/my-work", label: "My Work", icon: Target },
  { to: "/inbox", label: "Inbox", icon: Tray },
  { to: "/dashboard", label: "Dashboard", icon: House },
  { to: "/tasks", label: "Tasks", icon: ListChecks },
  { to: "/docs", label: "Docs", icon: BookOpen },
  { to: "/timesheet", label: "Timesheet", icon: Timer, hide: ["guest"] },
  { to: "/activity", label: "Activity Log", icon: ClockCounterClockwise, only: ["owner", "admin", "manager"] },
  { to: "/analytics", label: "Analytics", icon: ChartBar, hide: ["guest"] },
  { to: "/leaderboard", label: "Leaderboard", icon: Trophy, hide: ["guest"] },
  { to: "/help", label: "Help", icon: Question },
];

// Ctrl+K / ⌘K: jump to a task, project, sprint, person or page. `open` is controlled by AppShell.
export default function CommandPalette({ open, onOpenChange }) {
  const { currentOrg } = useOrg();
  const navigate = useNavigate();
  const [data, setData] = useState({ tasks: [], projects: [], sprints: [], members: [] });
  const [docs, setDocs] = useState([]);
  const role = currentOrg?.role;

  useEffect(() => {
    if (!open || !currentOrg) return;
    const base = `/orgs/${currentOrg.org_id}`;
    Promise.all([api.get(`${base}/tasks`), api.get(`${base}/projects`), api.get(`${base}/sprints`), api.get(`${base}/members`)])
      .then(([t, p, s, m]) => setData({ tasks: t.data, projects: p.data, sprints: s.data, members: m.data }))
      .catch(() => {});
    api.get(`${base}/docs`).then(({ data }) => setDocs(data)).catch(() => {});
  }, [open, currentOrg]);

  const go = (to) => { onOpenChange(false); navigate(to); };
  const projectMap = Object.fromEntries(data.projects.map((p) => [p.project_id, p]));
  // Open tasks first, then the rest; cmdk filters and ranks by what is typed.
  const tasks = [...data.tasks].sort((a, b) => Number(isDone(a)) - Number(isDone(b))).slice(0, 500);
  const pages = PAGES.filter((p) => !(p.hide || []).includes(role) && (!p.only || p.only.includes(role)));

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <DialogTitle className="sr-only">Search</DialogTitle>
      <DialogDescription className="sr-only">Search tasks, projects, sprints, people and pages</DialogDescription>
      <CommandInput placeholder="Search tasks, projects, people…" data-testid="command-input" />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>No results.</CommandEmpty>
        {role !== "guest" && (
          <CommandGroup heading="Actions">
            <CommandItem value="action new task create" onSelect={() => go("/tasks?new=1")}><Plus className="mr-2" /> New task</CommandItem>
          </CommandGroup>
        )}
        <CommandGroup heading="Tasks">
          {tasks.map((t) => {
            const p = projectMap[t.project_id];
            return (
              <CommandItem key={t.task_id} value={`task ${t.task_id}`} keywords={[t.title, taskKey(t, projectMap), ...(t.tags || [])]}
                onSelect={() => go(`/tasks?task=${t.task_id}`)} data-testid={`command-task-${t.task_id}`}>
                <CheckSquare className={`mr-2 ${isDone(t) ? "text-emerald-500" : "text-slate-400"}`} />
                <span className={`flex-1 truncate ${isDone(t) ? "text-slate-400 line-through" : ""}`}>{t.title}</span>
                {p && <span className="ml-2 text-[10px] font-mono text-slate-400">{taskKey(t, projectMap) || p.key}</span>}
              </CommandItem>
            );
          })}
        </CommandGroup>
        <CommandGroup heading="Docs">
          {docs.slice(0, 300).map((d) => (
            <CommandItem key={d.doc_id} value={`doc ${d.doc_id}`} keywords={[d.title, projectMap[d.project_id]?.name || "workspace"]}
              onSelect={() => go(`/docs/${d.doc_id}`)} data-testid={`command-doc-${d.doc_id}`}>
              <FileText className="mr-2 text-slate-400" /> <span className="flex-1 truncate">{d.title}</span>
              <span className="ml-2 text-[10px] text-slate-400">{projectMap[d.project_id]?.key || "Workspace"}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Projects">
          {data.projects.map((p) => (
            <CommandItem key={p.project_id} value={`project ${p.project_id}`} keywords={[p.name, p.key || ""]} onSelect={() => go(`/tasks?project=${p.project_id}`)}>
              <FolderOpen className="mr-2" style={{ color: p.color }} /> {p.name}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Sprints">
          {data.sprints.map((s) => (
            <CommandItem key={s.sprint_id} value={`sprint ${s.sprint_id}`} keywords={[s.name, projectMap[s.project_id]?.name || ""]} onSelect={() => go(`/tasks?sprint=${s.sprint_id}`)}>
              <Rocket className="mr-2 text-slate-400" /> {s.name}
              <span className="ml-2 text-xs text-slate-400">{projectMap[s.project_id]?.name}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        {role !== "guest" && (
          <CommandGroup heading="People">
            {data.members.map((m) => (
              <CommandItem key={m.user_id} value={`person ${m.user_id}`} keywords={[m.name || "", m.email || ""]} onSelect={() => go(`/tasks?assignee=${m.user_id}`)}>
                <User className="mr-2 text-slate-400" /> {personName(m)}
                <span className="ml-2 text-xs text-slate-400">tasks assigned</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Go to">
          {pages.map((p) => (
            <CommandItem key={p.to} value={`page ${p.label}`} keywords={[p.label]} onSelect={() => go(p.to)}>
              <p.icon className="mr-2 text-slate-400" /> {p.label}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

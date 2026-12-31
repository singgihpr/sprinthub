import React, { useEffect, useRef, useState } from "react";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Combobox } from "@/components/ui/combobox";
import { Plus, MagnifyingGlass, ListBullets, Kanban, ChartBar, CalendarBlank, Users, User, FolderOpen, CircleDashed, Rocket, Stack, UploadSimple } from "@phosphor-icons/react";
import useTaskData from "@/lib/useTaskData";
import { assigneesOf, inProject, projectMapOf, unionStatuses, listOrder, taskKey } from "@/lib/tasks";
import { api } from "@/lib/api";
import SavedViews from "@/components/SavedViews";
import TaskDialog from "@/components/TaskDialog";
import ImportDialog from "@/components/ImportDialog";
import TaskDetailPanel from "@/components/TaskDetailPanel";
import TagPicker from "@/components/TagPicker";
import { useSearchParams } from "react-router-dom";
import ListView from "@/components/views/ListView";
import BoardView from "@/components/views/BoardView";
import GanttView from "@/components/views/GanttView";
import CalendarView from "@/components/views/CalendarView";
import WorkloadView from "@/components/views/WorkloadView";

const VIEWS = [
  { key: "list", label: "List", icon: ListBullets },
  { key: "board", label: "Board", icon: Kanban },
  { key: "gantt", label: "Gantt", icon: ChartBar },
  { key: "calendar", label: "Calendar", icon: CalendarBlank },
  { key: "workload", label: "Workload", icon: Users },
];
const GROUP_OPTIONS = [
  { value: "none", label: "No grouping" },
  { value: "project", label: "Group by project" },
  { value: "tag", label: "Group by tag" },
];


export default function Tasks() {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const canEdit = currentOrg?.role !== "guest";
  const canImport = ["owner", "admin", "manager"].includes(currentOrg?.role);
  const [importOpen, setImportOpen] = useState(false);
  const { tasks, projects, members, sprints, load, saveTask } = useTaskData();
  const [tagFilter, setTagFilter] = useState([]);
  const [tagMode, setTagMode] = useState("any"); // task has any / all of the chosen tags
  const [query, setQuery] = useState("");
  // Links from search (Ctrl+K) can set a filter: ?project=, ?sprint=, ?assignee=, ?new=1.
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState(() => (VIEWS.some((v) => v.key === searchParams.get("view")) ? searchParams.get("view") : "list"));
  // A link with filters wins over the default saved view.
  const linkedFilters = useRef(["project", "sprint", "assignee", "view"].some((k) => searchParams.get(k))).current;
  const [assignee, setAssignee] = useState(() => searchParams.get("assignee") || localStorage.getItem("task_assignee_filter") || "all");
  const [projectFilter, setProjectFilter] = useState(() => searchParams.get("project") || "all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sprintFilter, setSprintFilter] = useState(() => searchParams.get("sprint") || "all");
  const [groupBy, setGroupBy] = useState(() => localStorage.getItem("task_group_by") || "none");
  const [dialog, setDialog] = useState({ open: false, task: null });
  // The open task lives in the URL (?task=ID) so its link can be shared.
  const detailId = searchParams.get("task");
  // Keep showing the last task while a new one (e.g. a duplicate) is not loaded yet,
  // so the panel does not close and reopen.
  const lastDetail = useRef(null);
  const found = tasks.find((t) => t.task_id === detailId) || null;
  if (found) lastDetail.current = found;
  if (!detailId) lastDetail.current = null;
  const detailTask = detailId ? found || lastDetail.current : null;
  const openDetail = (task) => setSearchParams((p) => { p.set("task", task.task_id); return p; });
  const closeDetail = () => setSearchParams((p) => { p.delete("task"); return p; });

  useEffect(() => { localStorage.setItem("task_assignee_filter", assignee); }, [assignee]);
  // Apply filter links again when search opens this page while it is already open.
  useEffect(() => {
    const p = searchParams.get("project"), s = searchParams.get("sprint"), a = searchParams.get("assignee"), v = searchParams.get("view");
    if (VIEWS.some((x) => x.key === v)) setView(v);
    if (p) setProjectFilter(p);
    if (s) setSprintFilter(s);
    if (a) setAssignee(a);
    if (searchParams.get("new") === "1" && canEdit) setDialog({ open: true, task: null });
    const key = searchParams.get("key"); // ?key=WEB-12 opens that task
    if (key && currentOrg) {
      api.get(`/orgs/${currentOrg.org_id}/tasks/by-key/${encodeURIComponent(key)}`)
        .then(({ data }) => setSearchParams((q) => { q.delete("key"); q.set("task", data.task_id); return q; }, { replace: true }))
        .catch(() => setSearchParams((q) => { q.delete("key"); return q; }, { replace: true }));
    }
    if (p || s || a || v || searchParams.get("new")) {
      setSearchParams((q) => { ["project", "sprint", "assignee", "view", "new"].forEach((k) => q.delete(k)); return q; }, { replace: true });
    }
  }, [searchParams, currentOrg]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { localStorage.setItem("task_group_by", groupBy); }, [groupBy]);

  const projectMap = projectMapOf(projects, tasks);
  const filtered = tasks.filter((t) => {
    if (query && !t.title.toLowerCase().includes(query.toLowerCase()) && taskKey(t, projectMap).toLowerCase() !== query.trim().toLowerCase()) return false;
    if (projectFilter !== "all" && !inProject(t, projectFilter)) return false;
    if (statusFilter !== "all" && t.status !== statusFilter) return false;
    if (sprintFilter === "backlog" && t.sprint_id) return false;
    if (sprintFilter !== "all" && sprintFilter !== "backlog" && t.sprint_id !== sprintFilter) return false;
    if (tagFilter.length && !tagFilter[tagMode === "all" ? "every" : "some"]((tag) => (t.tags || []).includes(tag))) return false;
    const who = assigneesOf(t);
    if (assignee === "all") return true;
    if (assignee === "me") return who.includes(user?.user_id);
    if (assignee === "unassigned") return who.length === 0;
    return who.includes(assignee);
  });
  // Previous/next in the detail panel follow the status grouping used by List and Board.
  const statusList = unionStatuses(Object.values(projectMap).filter((p) => projectFilter === "all" || p.project_id === projectFilter
    || tasks.some((t) => t.project_id === p.project_id && inProject(t, projectFilter))));
  const statusOrder = (view === "list" ? listOrder(statusList) : statusList).map((s) => s.key);
  const navList = [...filtered].sort((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status));
  const allTags = [...new Set(tasks.flatMap((t) => t.tags || []))].sort();

  // Fields for a task made with quick add: the filtered project (or the last one used), and the
  // assignee, sprint and tag filters, so the new task stays visible in the current view.
  const newTask = (status, projectId) => {
    const lastId = localStorage.getItem("quick_add_project");
    const project = projects.find((p) => p.project_id === (projectId || (projectFilter !== "all" ? projectFilter : lastId)))
      || projects.find((p) => p.project_id === lastId) || projects[0];
    if (!project) return null;
    const sprint = sprints.find((s) => s.sprint_id === sprintFilter && s.project_id === project.project_id);
    const who = assignee === "me" ? [user?.user_id] : !["all", "unassigned"].includes(assignee) ? [assignee] : [];
    return { project, assignee_ids: who, sprint_id: sprint?.sprint_id || null, tags: tagFilter };
  };
  const props = { tasks: filtered, allTasks: tasks, projects, members, sprints, onEdit: openDetail, reload: load, newTask: canEdit ? newTask : null };
  const listProps = { ...props, groupBy, projectFilter, statusFilter, tagFilter, saveTask };
  const viewState = { view, groupBy, projectFilter, statusFilter, sprintFilter, assignee, tagFilter, tagMode, query };
  const applyView = (st) => {
    setView(st.view || "list"); setGroupBy(st.groupBy || "none");
    setProjectFilter(st.projectFilter || "all"); setStatusFilter(st.statusFilter || "all"); setSprintFilter(st.sprintFilter || "all");
    setAssignee(st.assignee || "all"); setTagFilter(st.tagFilter || []); setTagMode(st.tagMode || "any"); setQuery(st.query || "");
  };

  const projectOptions = [{ value: "all", label: "All projects" }, ...projects.map((p) => ({ value: p.project_id, label: p.name }))];
  const statusOptions = [{ value: "all", label: "All statuses" }, ...statusList.map((s) => ({ value: s.key, label: s.label }))];
  const sprintOptions = [
    { value: "all", label: "All sprints" },
    { value: "backlog", label: "Backlog" },
    ...sprints.map((s) => ({ value: s.sprint_id, label: s.name })),
  ];
  const assigneeOptions = [
    { value: "all", label: "All assignees" },
    { value: "me", label: "Assigned to me" },
    { value: "unassigned", label: "Unassigned" },
    ...members.filter((m) => m.user_id !== user?.user_id).map((m) => ({ value: m.user_id, label: m.name || m.email })),
  ];

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Work</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Tasks</h1>
          <p className="text-sm text-slate-500 mt-2">Sprint backlog & routine work — pick your view.</p>
        </div>
        <div className="flex gap-2">
          {canImport && (
            <Button variant="outline" className="gap-2" onClick={() => setImportOpen(true)} data-testid="tasks-import-btn">
              <UploadSimple size={16} /> Import
            </Button>
          )}
          {canEdit && projects.length > 0 && (
            <Button className="bg-indigo-600 hover:bg-indigo-700 gap-2" onClick={() => setDialog({ open: true, task: null })} data-testid="new-task-btn">
              <Plus size={16} weight="bold" /> New task
            </Button>
          )}
        </div>
        {canImport && <ImportDialog open={importOpen} onOpenChange={setImportOpen} projects={projects} onImported={load}
          defaultProjectId={projectFilter !== "all" ? projectFilter : ""} />}
      </div>

      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex flex-wrap items-center gap-2 max-w-full">
        <SavedViews state={viewState} apply={applyView} skipDefault={linkedFilters} />
        <Tabs value={view} onValueChange={setView} className="max-w-full overflow-x-auto">
          <TabsList className="bg-card border border-slate-200 h-10 p-1">
            {VIEWS.map((v) => (
              <TabsTrigger key={v.key} value={v.key} data-testid={`view-${v.key}`} className="gap-2 data-[state=active]:bg-indigo-600 data-[state=active]:text-white">
                <v.icon size={15} weight="duotone" />
                {v.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
          {view === "list" && (
            <Combobox value={groupBy} onValueChange={setGroupBy} options={GROUP_OPTIONS}
              icon={<Stack size={14} className="mr-1 text-slate-400 shrink-0" />}
              className="h-10 w-full sm:w-44 bg-card" data-testid="group-by" />
          )}
          <Combobox value={projectFilter} onValueChange={setProjectFilter} options={projectOptions}
            icon={<FolderOpen size={14} className="mr-1 text-slate-400 shrink-0" />}
            className="h-10 w-full sm:w-48 bg-card" data-testid="project-filter" />
          <Combobox value={statusFilter} onValueChange={setStatusFilter} options={statusOptions}
            icon={<CircleDashed size={14} className="mr-1 text-slate-400 shrink-0" />}
            className="h-10 w-full sm:w-44 bg-card" data-testid="status-filter" />
          <Combobox value={sprintFilter} onValueChange={setSprintFilter} options={sprintOptions}
            icon={<Rocket size={14} className="mr-1 text-slate-400 shrink-0" />}
            className="h-10 w-full sm:w-48 bg-card" data-testid="sprint-filter" />
          {allTags.length > 0 && (
            <div className="w-full sm:w-auto sm:min-w-40 sm:max-w-72">
              <TagPicker value={tagFilter} onChange={setTagFilter} allTags={allTags} creatable={false}
                placeholder="All tags" className="min-h-10 bg-card" data-testid="tag-filter" />
            </div>
          )}
          {tagFilter.length > 1 && (
            <div className="flex h-10 rounded-md border border-slate-200 bg-card p-1 text-xs" role="group" aria-label="Tag match" data-testid="tag-mode">
              {[["any", "Any tag"], ["all", "All tags"]].map(([m, label]) => (
                <button key={m} type="button" aria-pressed={tagMode === m} onClick={() => setTagMode(m)} data-testid={`tag-mode-${m}`}
                  className={`px-2.5 rounded ${tagMode === m ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}>{label}</button>
              ))}
            </div>
          )}
          <Combobox value={assignee} onValueChange={setAssignee} options={assigneeOptions}
            icon={<User size={14} className="mr-1 text-slate-400 shrink-0" />}
            className="h-10 w-full sm:w-52 bg-card" data-testid="assignee-filter" />
          <div className="relative w-full sm:w-auto">
            <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks…" className="pl-9 h-10 w-full sm:w-64" data-testid="task-search" />
          </div>
        </div>
      </div>

      <div data-testid={`view-content-${view}`}>
        {view === "list" && <ListView {...listProps} />}
        {view === "board" && <BoardView {...props} />}
        {view === "gantt" && <GanttView {...props} />}
        {view === "calendar" && <CalendarView {...props} />}
        {view === "workload" && <WorkloadView {...props} />}
      </div>

      <TaskDialog
        open={dialog.open} onOpenChange={(o) => setDialog({ open: o, task: o ? dialog.task : null })}
        task={dialog.task} projects={projects} members={members} sprints={sprints}
        onSaved={load}
      />
      <TaskDetailPanel
        open={Boolean(detailTask)} onOpenChange={(o) => { if (!o) closeDetail(); }}
        task={detailTask} allTasks={tasks} navList={navList} onOpenTask={openDetail}
        projects={projects} members={members} sprints={sprints}
        onChanged={load}
      />
    </div>
  );
}

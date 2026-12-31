import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useOrg } from "@/context/OrgContext";
import { CaretDown, Play, Stop, Clock } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { assigneesOf, categoryOf, projectMapOf, taskKey, timerSwitchedMessage } from "@/lib/tasks";

// Your tasks in progress, loaded when the menu opens; picking one starts its timer (and saves the running one).
function SwitchMenu({ currentTaskId, children }) {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const base = `/orgs/${currentOrg?.org_id}`;

  const load = async (open) => {
    if (!open) return;
    setItems(null);
    try {
      const [t, p] = await Promise.all([api.get(`${base}/tasks`), api.get(`${base}/projects`)]);
      const projectMap = projectMapOf(p.data, t.data);
      setItems(t.data
        .filter((x) => x.task_id !== currentTaskId && categoryOf(x) === "active" && assigneesOf(x).includes(user?.user_id))
        .sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""))
        .map((x) => ({ id: x.task_id, title: x.title, key: taskKey(x, projectMap) })));
    } catch {
      setItems([]);
      toast.error("Could not load your tasks");
    }
  };
  const start = async (id) => {
    try {
      const { data } = await api.post(`${base}/timer/start`, { task_id: id });
      toast.success(timerSwitchedMessage(data));
      window.dispatchEvent(new Event("timer-changed"));
      if (data.stopped) window.dispatchEvent(new Event("data-changed"));
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    }
  };

  return (
    <DropdownMenu onOpenChange={load}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto" data-testid="timer-switch-menu">
        <DropdownMenuLabel className="text-xs font-medium text-slate-500">{currentTaskId ? "Switch timer to" : "Start timer on"}</DropdownMenuLabel>
        {items === null && <p className="px-2 py-2 text-sm text-slate-500">Loading…</p>}
        {items?.length === 0 && <p className="px-2 py-2 text-sm text-slate-500">No {currentTaskId ? "other " : ""}tasks in progress assigned to you.</p>}
        {items?.map((x) => (
          <DropdownMenuItem key={x.id} onSelect={() => start(x.id)} className="gap-2 cursor-pointer" data-testid={`timer-switch-${x.id}`}>
            <Play size={14} weight="fill" className="shrink-0 text-orange-600" />
            <span className="flex-1 truncate">{x.title}</span>
            {x.key && <span className="shrink-0 text-[10px] font-mono text-slate-500">{x.key}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function TaskTimer() {
  const { currentOrg } = useOrg();
  const [timer, setTimer] = useState(null);
  const [task, setTask] = useState(null);
  const [elapsed, setElapsed] = useState(0);

  const shownTask = useRef(null); // id of the task whose title is loaded

  const refresh = async () => {
    if (!currentOrg) return;
    try {
      const { data } = await api.get(`/orgs/${currentOrg.org_id}/timer`);
      if (data && data.task_id) {
        setTimer(data);
        if (shownTask.current === data.task_id) return;
        const tasks = await api.get(`/orgs/${currentOrg.org_id}/tasks`);
        setTask(tasks.data.find((t) => t.task_id === data.task_id) || null);
        shownTask.current = data.task_id;
      } else {
        setTimer(null); setTask(null); shownTask.current = null;
      }
    } catch { /* ignore */ }
  };

  useEffect(() => { refresh(); }, [currentOrg]);

  useEffect(() => {
    if (!timer) return;
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - new Date(timer.started_at).getTime()) / 1000)));
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [timer]);

  useEffect(() => {
    const handler = () => refresh();
    window.addEventListener("timer-changed", handler);
    const every = setInterval(handler, 30000); // someone else may finish the task, which stops this timer
    return () => { window.removeEventListener("timer-changed", handler); clearInterval(every); };
  }, [currentOrg]);

  const stop = async () => {
    try {
      await api.post(`/orgs/${currentOrg.org_id}/timer/stop`);
    } catch (e) {
      if (e.response?.status !== 404) { toast.error(formatApiErrorDetail(e.response?.data?.detail)); return; } // 404: already stopped
    }
    setTimer(null); setTask(null); setElapsed(0); shownTask.current = null;
    window.dispatchEvent(new Event("data-changed"));
  };

  if (!timer) {
    const idle = <><Clock size={16} /><span>No active timer</span></>;
    if (!currentOrg || currentOrg.role === "guest") return <div className="flex items-center gap-2 text-xs text-slate-500">{idle}</div>;
    return (
      <SwitchMenu>
        <Button variant="ghost" size="sm" className="h-9 gap-2 px-2 text-xs font-normal text-slate-500" title="Start a timer" data-testid="timer-switch-btn">
          {idle}<CaretDown size={12} />
        </Button>
      </SwitchMenu>
    );
  }

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  return (
    <div className="flex items-center gap-3 px-3 py-1.5 rounded-full bg-orange-50 border border-orange-200 timer-active" data-testid="timer-widget">
      <div className="w-2 h-2 rounded-full bg-orange-500" />
      <SwitchMenu currentTaskId={timer.task_id}>
        <button type="button" className="flex items-center gap-2 rounded text-sm" title="Switch to another task" data-testid="timer-switch-btn">
          <span className="font-medium text-orange-800 truncate max-w-[72px] sm:max-w-[180px]">{task?.title || "Task"}</span>
          <span className="font-mono text-orange-600">{mm}:{ss}</span>
          <CaretDown size={12} className="shrink-0 text-orange-700" />
        </button>
      </SwitchMenu>
      <Button size="sm" variant="ghost" className="h-7 px-2 hover:bg-orange-100 text-orange-700" onClick={stop} aria-label="Stop timer" title="Stop timer" data-testid="timer-stop-btn">
        <Stop size={14} weight="fill" />
      </Button>
    </div>
  );
}

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useOrg } from "@/context/OrgContext";
import { CaretDown, Play, Stop, Clock } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { assigneesOf, categoryOf, fmtDuration, projectMapOf, taskKey, TIMER_ASK, TIMER_MAX, timerSwitchedMessage } from "@/lib/tasks";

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

// The last time the clock showed "HH:MM", as a Date.
const lastTimeAt = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  if (d > new Date()) d.setDate(d.getDate() - 1);
  return d;
};
const clock = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

// Asks about a timer that has run for a while: keep it, stop it, or stop it at the time the work really ended.
function StillWorking({ timer, title, onConfirm, onStop }) {
  const [endedAt, setEndedAt] = useState(null); // "HH:MM" while choosing a time
  const started = new Date(timer.started_at);
  const end = endedAt ? lastTimeAt(endedAt) : null;
  const valid = end && end >= started;
  return (
    <div role="region" aria-label="Timer check" className="fixed right-4 top-16 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-card p-4 shadow-lg sm:absolute sm:right-0 sm:top-full sm:mt-2" data-testid="timer-check">
      <p className="text-sm font-medium text-slate-900 break-words" role="status">Still working on {title}?</p>
      <p className="mt-1 text-xs text-slate-500">Running since {clock(started)}. It stops on its own at {clock(new Date(started.getTime() + TIMER_MAX * 1000))}.</p>
      {endedAt === null ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={onConfirm} data-testid="timer-check-yes">Still working</Button>
          <Button size="sm" variant="outline" onClick={() => onStop()} data-testid="timer-check-stop">Stop now</Button>
          <Button size="sm" variant="ghost" onClick={() => setEndedAt("")} data-testid="timer-check-earlier">I stopped earlier…</Button>
        </div>
      ) : (
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); if (valid) onStop(end); }}>
          <label className="flex items-center gap-2 text-sm text-slate-700">Stopped at
            <Input type="time" value={endedAt} onChange={(e) => setEndedAt(e.target.value)} className="h-9 w-32" autoFocus required data-testid="timer-check-time" />
          </label>
          {end && <p className={`text-xs ${valid ? "text-slate-500" : "text-red-600"}`}>{valid ? `${fmtDuration(Math.max(1, Math.floor((end - started) / 60000)))} will be saved.` : `Choose a time after ${clock(started)}, when the timer started.`}</p>}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!valid} data-testid="timer-check-save">Stop timer</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEndedAt(null)}>Back</Button>
          </div>
        </form>
      )}
    </div>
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

  const confirm = async () => {
    try {
      const { data } = await api.post(`/orgs/${currentOrg.org_id}/timer/confirm`);
      setTimer(data);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
      refresh();
    }
  };

  const stop = async (at) => {
    try {
      const { data } = await api.post(`/orgs/${currentOrg.org_id}/timer/stop`, at ? { stopped_at: at.toISOString() } : undefined);
      if (at) toast.success(`Timer stopped. ${fmtDuration(data.minutes)} saved.`);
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

  const asked = timer.confirmed_at || timer.started_at; // the last time we knew the timer was right
  const check = timer.reminded_at > asked || Date.now() - new Date(asked).getTime() > TIMER_ASK * 1000;

  return (
    <div className="sm:relative">
      <div className="flex items-center gap-3 px-3 py-1.5 rounded-full bg-orange-50 border border-orange-200 timer-active" data-testid="timer-widget">
        <div className="w-2 h-2 rounded-full bg-orange-500" />
        <SwitchMenu currentTaskId={timer.task_id}>
          <button type="button" className="flex items-center gap-2 rounded text-sm" title="Switch to another task" data-testid="timer-switch-btn">
            <span className="font-medium text-orange-800 truncate max-w-[72px] sm:max-w-[180px]">{task?.title || "Task"}</span>
            <span className="font-mono text-orange-600">{mm}:{ss}</span>
            <CaretDown size={12} className="shrink-0 text-orange-700" />
          </button>
        </SwitchMenu>
        <Button size="sm" variant="ghost" className="h-7 px-2 hover:bg-orange-100 text-orange-700" onClick={() => stop()} aria-label="Stop timer" title="Stop timer" data-testid="timer-stop-btn">
          <Stop size={14} weight="fill" />
        </Button>
      </div>
      {check && <StillWorking key={timer.timer_id} timer={timer} title={task?.title || "this task"} onConfirm={confirm} onStop={stop} />}
    </div>
  );
}

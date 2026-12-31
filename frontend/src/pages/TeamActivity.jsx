import React, { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { TIMER_ALERT, TIMER_ASK } from "@/lib/tasks";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import InfoTip from "@/components/InfoTip";
import { ArrowsClockwise, BellRinging, Timer, ListChecks, Clock, Warning, WarningCircle } from "@phosphor-icons/react";

// A running timer turns amber when it is worth asking about, red when it is probably forgotten.
const TIMER_STYLES = {
  normal: { box: "border-orange-200 bg-orange-50/60", dot: "bg-orange-500", label: "text-orange-600", key: "border-orange-200 text-orange-700", time: "text-orange-700" },
  long: { box: "border-amber-400 bg-amber-100/70", dot: "bg-amber-500", label: "text-amber-800", key: "border-amber-300 text-amber-800", time: "text-amber-800" },
  alert: { box: "border-red-300 bg-red-50/60", dot: "bg-red-500", label: "text-red-600", key: "border-red-200 text-red-700", time: "text-red-700" },
};
const timerLevel = (sec) => (sec > TIMER_ALERT ? "alert" : sec > TIMER_ASK ? "long" : "normal");
const TIMER_LABELS = { normal: "Working on", long: "Running > 2h", alert: "Running > 5h" };

function fmtMinutes(m) {
  if (!m) return "0m";
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}h ${mm}m` : `${mm}m`;
}

function fmtElapsed(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const PRIO_STYLES = {
  urgent: "bg-red-100 text-red-700",
  high: "bg-orange-100 text-orange-700",
  medium: "bg-slate-100 text-slate-600",
  low: "bg-slate-50 text-slate-500",
};

export default function TeamActivity() {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    if (!currentOrg) return;
    try {
      const { data } = await api.get(`/orgs/${currentOrg.org_id}/team-activity`);
      setData(data); setTick(0); setErr(""); // elapsed_seconds is fresh: count from it again
    } catch (e) {
      setErr(e.response?.status === 403 ? "You need admin or manager role to view team activity." : "Failed to load");
    }
  }, [currentOrg]);

  useEffect(() => { load(); }, [load]);
  // Live refresh every 15s + tick every 1s for elapsed. Stop polling if we get an error (e.g. 403).
  useEffect(() => {
    if (err) return;
    const r = setInterval(load, 15000);
    const t = setInterval(() => setTick((v) => v + 1), 1000);
    return () => { clearInterval(r); clearInterval(t); };
  }, [load, err]);

  const remind = async (m) => {
    try {
      await api.post(`/orgs/${currentOrg.org_id}/timer/${m.user_id}/remind`);
      toast.success(`Reminder sent to ${m.name || m.email}`);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    }
    load();
  };

  if (err) {
    return (
      <div className="p-8">
        <Card className="p-8 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)] flex items-center gap-4">
          <Warning size={28} className="text-amber-500" />
          <div>
            <div className="font-medium text-slate-900">Access restricted</div>
            <div className="text-sm text-slate-500 mt-1">{err}</div>
          </div>
        </Card>
      </div>
    );
  }

  if (!data) return <div className="p-8 text-slate-500">Loading team activity…</div>;

  const activeTimers = data.members.filter((m) => m.active_timer).length;
  const longTimers = data.members.filter((m) => m.active_timer && timerLevel(m.active_timer.elapsed_seconds + tick) !== "normal");
  const anyAlert = longTimers.some((m) => timerLevel(m.active_timer.elapsed_seconds + tick) === "alert");
  const totalInProgress = data.members.reduce((s, m) => s + m.in_progress_tasks.length, 0);
  const totalLoggedToday = data.members.reduce((s, m) => s + m.logged_today_minutes, 0);

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Live</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Team Activity</h1>
          <p className="text-sm text-slate-500 mt-2">What everyone is working on, right now. Auto-refreshes every 15s.</p>
        </div>
        <Button variant="outline" onClick={load} className="gap-2" data-testid="refresh-activity-btn">
          <ArrowsClockwise size={14} /> Refresh
        </Button>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="p-5 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center">
              <Timer size={20} weight="duotone" />
            </div>
            <InfoTip text="Teammates who currently have a running task timer." className="block">
              <div className="text-2xl font-display font-semibold">{activeTimers}</div>
              <div className="text-xs text-slate-500">Active timers now</div>
            </InfoTip>
          </div>
        </Card>
        <Card className={`p-5 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)] ${anyAlert ? "ring-2 ring-red-200" : longTimers.length ? "ring-2 ring-amber-200" : ""}`} data-testid="long-timers-kpi">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${anyAlert ? "bg-red-100 text-red-700" : longTimers.length ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-500"}`}>
              <WarningCircle size={20} weight="duotone" />
            </div>
            <InfoTip text="Timers running for more than 2 hours. It can be long work or a forgotten timer. Red after 5 hours; a timer stops on its own at 6 hours." className="block">
              <div className="text-2xl font-display font-semibold">{longTimers.length}</div>
              <div className="text-xs text-slate-500">Running {'>'} 2h</div>
            </InfoTip>
          </div>
        </Card>
        <Card className="p-5 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
              <ListChecks size={20} weight="duotone" />
            </div>
            <InfoTip text="Tasks with status 'In Progress' across all teammates." className="block">
              <div className="text-2xl font-display font-semibold">{totalInProgress}</div>
              <div className="text-xs text-slate-500">Tasks in progress</div>
            </InfoTip>
          </div>
        </Card>
        <Card className="p-5 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
              <Clock size={20} weight="duotone" />
            </div>
            <InfoTip text="Total time the whole team logged today." className="block">
              <div className="text-2xl font-display font-semibold">{fmtMinutes(totalLoggedToday)}</div>
              <div className="text-xs text-slate-500">Logged today (team)</div>
            </InfoTip>
          </div>
        </Card>
      </div>

      {/* Member rows */}
      <div className="space-y-3">
        {data.members.map((m) => {
          const initials = (m.name || m.email || "?").slice(0, 2).toUpperCase();
          const elapsed = m.active_timer ? m.active_timer.elapsed_seconds + tick : 0;
          const level = timerLevel(elapsed);
          const style = TIMER_STYLES[level];
          const overloaded = m.remaining_week_hours > 40;
          const capacityPct = (m.remaining_week_hours / 40) * 100;
          return (
            <Card key={m.user_id} className="p-5 border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)]" data-testid={`activity-row-${m.user_id}`}>
              <div className="flex flex-col lg:flex-row lg:items-center gap-5">
                {/* Identity */}
                <div className="flex items-center gap-3 lg:w-64">
                  <Avatar className="h-11 w-11">
                    <AvatarImage src={m.picture} />
                    <AvatarFallback className="bg-indigo-100 text-indigo-700 text-sm">{initials}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">{m.name || m.email}</div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <Badge variant="secondary" className="capitalize text-[10px]">{m.role}</Badge>
                      <span className="text-xs text-slate-500 truncate">{m.email}</span>
                    </div>
                  </div>
                </div>

                {/* Active timer */}
                <div className="flex-1 min-w-0">
                  {m.active_timer ? (
                    <div className={`rounded-lg border px-3 py-2.5 flex items-center gap-3 ${style.box}`} data-testid={`active-timer-${m.user_id}`}>
                      <span className={`w-2 h-2 rounded-full timer-active ${style.dot}`} />
                      <div className="min-w-0 flex-1">
                        <div className={`text-xs uppercase tracking-wider font-medium ${style.label}`}>
                          {TIMER_LABELS[level]}
                        </div>
                        <div className="text-sm font-medium text-slate-900 truncate">{m.active_timer.task_title}</div>
                      </div>
                      {m.active_timer.project_key && (
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded bg-card border ${style.key}`}>{m.active_timer.project_key}</span>
                      )}
                      <div className={`font-mono text-lg tabular-nums ${style.time}`}>{fmtElapsed(elapsed)}</div>
                      {level !== "normal" && m.user_id !== user?.user_id && (
                        m.active_timer.unconfirmed ? (
                          <Button size="sm" variant="outline" className="h-8 gap-1.5 shrink-0" disabled={m.active_timer.reminded} onClick={() => remind(m)}
                            title={m.active_timer.reminded ? "Reminded in the last hour" : "Ask by notification and email if they are still working on this"} data-testid={`remind-${m.user_id}`}>
                            <BellRinging size={14} /> {m.active_timer.reminded ? "Reminded" : "Remind"}
                          </Button>
                        ) : <span className="shrink-0 text-xs text-slate-600" title="They confirmed in the last 2 hours that they are still working on this">Confirmed</span>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center gap-3 text-slate-500 text-sm">
                      <Timer size={16} />
                      <span>No active timer</span>
                    </div>
                  )}
                </div>

                {/* Stats */}
                <div className="flex items-center gap-6 text-sm">
                  <InfoTip text="Open tasks assigned to this person — anything not yet Done." className="block">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">Active</div>
                    <div className="font-display font-semibold">{m.active_count}</div>
                  </InfoTip>
                  <InfoTip text="Time this person has logged today." className="block">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">Today</div>
                    <div className="font-display font-semibold">{fmtMinutes(m.logged_today_minutes)}</div>
                  </InfoTip>
                  <InfoTip text="Time this person has logged over the last 7 days." className="block">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">Week</div>
                    <div className="font-display font-semibold">{fmtMinutes(m.logged_week_minutes)}</div>
                  </InfoTip>
                </div>
              </div>

              {/* Details grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5 pt-5 border-t border-slate-100">
                {/* In progress list */}
                <div className="md:col-span-1">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium mb-2">In progress</div>
                  {m.in_progress_tasks.length === 0 ? (
                    <div className="text-xs text-slate-400">Nothing in progress</div>
                  ) : (
                    <ul className="space-y-1.5">
                      {m.in_progress_tasks.map((t) => (
                        <li key={t.task_id} className="flex items-center gap-2 text-sm">
                          <Badge className={`${PRIO_STYLES[t.priority]} border-0 text-[10px] capitalize`}>{t.priority}</Badge>
                          <span className="text-slate-800 truncate flex-1">{t.title}</span>
                          {t.project_key && <span className="text-[10px] font-mono text-slate-400">{t.project_key}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Capacity */}
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium mb-2">Workload capacity</div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-slate-500">{m.remaining_week_hours.toFixed(1)}h left / 40h</span>
                    <InfoTip text="Work left this week vs 40 hours: estimate minus logged time, for tasks in progress, due by Sunday or overdue. Over 100% means overloaded." className="font-semibold">
                      <span className={overloaded ? "text-orange-600" : "text-slate-700"}>{capacityPct.toFixed(0)}%</span>
                    </InfoTip>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full ${overloaded ? "bg-orange-500" : "bg-indigo-600"} transition-all`} style={{ width: `${Math.min(100, capacityPct)}%` }} />
                  </div>
                  {m.unestimated_count > 0 && (
                    <div className="text-xs text-amber-600 mt-1.5" data-testid={`unestimated-${m.user_id}`}>
                      {m.unestimated_count} of {m.week_task_count} {m.week_task_count === 1 ? "task has" : "tasks have"} no estimate
                    </div>
                  )}
                </div>

                {/* Recent activity */}
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium mb-2">Recent time</div>
                  {m.recent_activity.length === 0 ? (
                    <div className="text-xs text-slate-400">No recent entries</div>
                  ) : (
                    <ul className="space-y-1 text-xs">
                      {m.recent_activity.slice(0, 3).map((e, i) => (
                        <li key={i} className="flex items-center justify-between gap-2">
                          <span className="text-slate-700 truncate flex-1">{e.task_title}</span>
                          <span className="font-mono text-slate-500 shrink-0">{fmtMinutes(e.minutes)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
        {data.members.length === 0 && (
          <div className="text-center py-12 text-slate-500">No members yet.</div>
        )}
      </div>
    </div>
  );
}

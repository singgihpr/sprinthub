import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "@phosphor-icons/react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { describeActivity } from "@/lib/tasks";

const POLL_MS = 60000;

export function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function NotificationBell() {
  const { currentOrg } = useOrg();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const [members, setMembers] = useState({});

  const load = useCallback(async () => {
    if (!currentOrg) return;
    try {
      const { data } = await api.get(`/orgs/${currentOrg.org_id}/notifications`);
      setData(data);
    } catch { /* keep the last list */ }
  }, [currentOrg]);

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    window.addEventListener("notifications-changed", load); // the Inbox marked some as read
    return () => { clearInterval(id); window.removeEventListener("notifications-changed", load); };
  }, [load]);

  useEffect(() => {
    if (!open || !currentOrg) return;
    load();
    api.get(`/orgs/${currentOrg.org_id}/members`).then(({ data }) => setMembers(Object.fromEntries(data.map((m) => [m.user_id, m]))));
  }, [open, currentOrg, load]);

  const markRead = async (ids) => {
    await api.post(`/orgs/${currentOrg.org_id}/notifications/read`, { ids });
    load();
  };
  const openItem = (n) => {
    if (!n.read) markRead([n.notification_id]);
    setOpen(false);
    navigate(`/tasks/${n.task_id}`);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="relative h-9 w-9 p-0" aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ""}`} data-testid="notification-bell">
          <Bell size={20} />
          {data.unread > 0 && (
            <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-semibold leading-4 text-center" data-testid="notification-count">
              {data.unread > 99 ? "99+" : data.unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 sm:w-96 p-0">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <span className="text-sm font-semibold text-slate-900">Notifications</span>
          {data.unread > 0 && (
            <button type="button" className="text-xs text-indigo-600 hover:underline" onClick={() => markRead(null)} data-testid="notifications-read-all">Mark all as read</button>
          )}
        </div>
        <ul className="max-h-96 overflow-y-auto divide-y divide-slate-100">
          {data.items.length === 0 && <li className="px-4 py-6 text-sm text-slate-500 text-center">You're all caught up.</li>}
          {data.items.map((n) => {
            const actor = members[n.actor_id];
            return (
              <li key={n.notification_id}>
                <button type="button" onClick={() => openItem(n)} className={`w-full text-left px-4 py-3 hover:bg-slate-50 flex gap-2 ${n.read ? "" : "bg-indigo-50/50"}`}>
                  {!n.read && <span className="mt-1.5 h-2 w-2 rounded-full bg-indigo-600 shrink-0" aria-label="Unread" />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-slate-700">
                      {n.actor_id || n.activity?.actor_name ? <><span className="font-medium text-slate-900">{actor?.name || actor?.email || n.activity?.actor_name || "Someone"}</span>{" "}</> : "⏰ "}
                      {describeActivity(n.activity, { memberMap: members })}
                    </span>
                    <span className="block text-xs text-slate-500 truncate mt-0.5">{n.task_title} · {timeAgo(n.created_at)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => { setOpen(false); navigate("/inbox"); }}
          className="block w-full border-t border-slate-100 px-4 py-2.5 text-center text-xs font-medium text-indigo-600 hover:bg-slate-50" data-testid="notifications-view-all">
          View all in Inbox
        </button>
      </PopoverContent>
    </Popover>
  );
}

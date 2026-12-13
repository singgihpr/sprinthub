import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { describeActivity, initials } from "@/lib/tasks";
import { timeAgo } from "@/components/NotificationBell";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";

const TABS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "mention", label: "Mentions" },
  { key: "assigned", label: "Assigned to me" },
  { key: "deadline", label: "Deadlines" },
];

// Every notification, with tabs and paging. The bell shows only the latest ones.
export default function Inbox() {
  const { currentOrg } = useOrg();
  const navigate = useNavigate();
  const [kind, setKind] = useState("all");
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [next, setNext] = useState(null);
  const [members, setMembers] = useState({});
  const [loading, setLoading] = useState(false);

  const fetchPage = useCallback(async (before) => {
    if (!currentOrg) return;
    setLoading(true);
    try {
      const { data } = await api.get(`/orgs/${currentOrg.org_id}/notifications`, { params: { kind, before: before || undefined, limit: 50 } });
      setItems((prev) => (before ? [...prev, ...data.items] : data.items));
      setUnread(data.unread);
      setNext(data.next_before);
    } finally {
      setLoading(false);
    }
  }, [currentOrg, kind]);
  useEffect(() => { fetchPage(null); }, [fetchPage]);
  useEffect(() => {
    if (!currentOrg) return;
    api.get(`/orgs/${currentOrg.org_id}/members`).then(({ data }) => setMembers(Object.fromEntries(data.map((m) => [m.user_id, m]))));
  }, [currentOrg]);

  const markRead = async (ids) => {
    await api.post(`/orgs/${currentOrg.org_id}/notifications/read`, { ids });
    setItems((list) => list.map((n) => (!ids || ids.includes(n.notification_id) ? { ...n, read: true } : n)));
    setUnread((u) => (ids ? Math.max(0, u - ids.length) : 0));
    window.dispatchEvent(new Event("notifications-changed"));
  };
  const open = (n) => {
    if (!n.read) markRead([n.notification_id]);
    navigate(`/tasks/${n.task_id}`);
  };

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Notifications</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Inbox</h1>
          <p className="text-sm text-slate-500 mt-2">{unread ? `${unread} unread` : "You're all caught up."} Deadline reminders arrive every morning at 07:00 WIB.</p>
        </div>
        {unread > 0 && <Button variant="outline" onClick={() => markRead(null)} data-testid="inbox-read-all">Mark all as read</Button>}
      </div>

      <Tabs value={kind} onValueChange={setKind}>
        <TabsList className="bg-card border border-slate-200 h-10 p-1 flex-wrap h-auto">
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key} data-testid={`inbox-tab-${t.key}`} className="data-[state=active]:bg-indigo-600 data-[state=active]:text-white">{t.label}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="bg-card border border-slate-200 rounded-lg shadow-[0_8px_30px_rgb(0,0,0,0.04)]" data-testid="inbox-list">
        {items.length === 0 && !loading && <p className="p-10 text-center text-sm text-slate-500">Nothing here.</p>}
        <ul className="divide-y divide-slate-100">
          {items.map((n) => {
            const actor = members[n.actor_id];
            return (
              <li key={n.notification_id} className={`flex items-start gap-3 px-4 py-3 ${n.read ? "" : "bg-indigo-50/40"}`} data-testid="inbox-item">
                <span className={`h-8 w-8 shrink-0 rounded-full text-xs font-semibold inline-flex items-center justify-center ${n.actor_id ? "bg-indigo-50 text-indigo-700" : "bg-amber-50 text-amber-600"}`}>
                  {n.actor_id ? initials(actor) : "⏰"}
                </span>
                <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                  <span className="block text-sm text-slate-700">
                    {(n.actor_id || n.activity?.actor_name) && <span className="font-medium text-slate-900">{actor?.name || actor?.email || n.activity?.actor_name || "Someone"} </span>}
                    {describeActivity(n.activity, { memberMap: members })}
                  </span>
                  <span className="block text-xs text-slate-500 truncate mt-0.5">{n.task_title} · {timeAgo(n.created_at)}</span>
                </button>
                {!n.read && (
                  <button type="button" onClick={() => markRead([n.notification_id])} className="text-xs text-indigo-600 hover:underline shrink-0 mt-1" data-testid="inbox-mark-read">Mark read</button>
                )}
              </li>
            );
          })}
        </ul>
        {next && (
          <div className="border-t border-slate-100 p-3 text-center">
            <Button variant="outline" size="sm" disabled={loading} onClick={() => fetchPage(next)}>Load older</Button>
          </div>
        )}
      </div>
    </div>
  );
}

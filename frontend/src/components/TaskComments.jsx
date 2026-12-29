import React, { useEffect, useState, useRef, useCallback } from "react";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { At, PaperPlaneTilt, Smiley, CheckCircle, Circle } from "@phosphor-icons/react";

const EMOJI = ["👍", "❤️", "😄", "🎉", "👀", "✅"];

function renderBody(body) {
  // Highlight @email mentions
  const parts = body.split(/(@[\w.+-]+@[\w-]+\.[\w.-]+)/g);
  return parts.map((p, i) =>
    p.startsWith("@") && p.includes("@", 1) ? (
      <span key={i} className="bg-indigo-100 text-indigo-700 rounded px-1 font-medium">{p}</span>
    ) : (
      <span key={i}>{p}</span>
    )
  );
}

function timeAgo(iso) {
  if (!iso) return "";
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const initials = (name) => (name || "?").slice(0, 2).toUpperCase();

// Text box with @mention suggestions. withAssign adds an "Assign to" picker.
function Composer({ members, onSubmit, placeholder, submitLabel = "Comment", withAssign = false, autoFocus = false, onCancel, testId = "comment" }) {
  const { user } = useAuth();
  const [body, setBody] = useState("");
  const [assignee, setAssignee] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const ref = useRef(null);

  const lastWord = body.split(/\s+/).pop() || "";
  const mentionQuery = lastWord.startsWith("@") ? lastWord.slice(1).toLowerCase() : null;
  const suggestions = mentionQuery !== null
    ? members.filter((m) => (m.email || "").toLowerCase().includes(mentionQuery) || (m.name || "").toLowerCase().includes(mentionQuery)).slice(0, 5)
    : [];

  const pickMention = (m) => {
    const words = body.split(/\s+/);
    words[words.length - 1] = `@${m.email}`;
    const next = words.join(" ") + " ";
    setBody(next);
    setSuggestOpen(false);
    setTimeout(() => { ref.current?.focus(); ref.current?.setSelectionRange(next.length, next.length); }, 0);
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(body.trim(), assignee || null);
      setBody(""); setAssignee("");
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="flex items-start gap-2">
      <Avatar className="h-7 w-7 shrink-0 mt-1">
        <AvatarImage src={user?.picture} />
        <AvatarFallback className="text-[10px] bg-slate-200 text-slate-700">{initials(user?.name || user?.email)}</AvatarFallback>
      </Avatar>
      <div className="flex-1 min-w-0">
        <Textarea ref={ref} value={body} autoFocus={autoFocus} rows={2} className="text-sm" placeholder={placeholder}
          onChange={(e) => { setBody(e.target.value); setSuggestOpen(true); }}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e); if (e.key === "Escape") onCancel?.(); }}
          data-testid={`${testId}-input`} />
        {suggestOpen && suggestions.length > 0 && (
          <div className="mt-1 border border-slate-200 rounded-md bg-card shadow-sm max-h-40 overflow-auto">
            {suggestions.map((m) => (
              <button key={m.user_id} type="button" onClick={() => pickMention(m)}
                className="w-full text-left px-3 py-1.5 text-sm hover:bg-indigo-50 flex items-center gap-2" data-testid={`mention-${m.user_id}`}>
                <At size={14} className="text-slate-400" />
                <span className="font-medium text-slate-900">{m.name || m.email}</span>
                <span className="text-xs text-slate-500">{m.email}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
          {withAssign ? (
            <Combobox value={assignee} onValueChange={setAssignee} placeholder="Assign to…" className="h-8 w-44 text-xs"
              options={[{ value: "", label: "Not assigned" }, ...members.map((m) => ({ value: m.user_id, label: m.name || m.email }))]}
              data-testid="comment-assign" />
          ) : <span className="text-[11px] text-slate-400">Cmd/Ctrl + Enter to send</span>}
          <div className="flex gap-2">
            {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
            <Button type="submit" size="sm" disabled={busy || !body.trim()} className="bg-indigo-600 hover:bg-indigo-700 gap-2" data-testid={`${testId}-submit-btn`}>
              <PaperPlaneTilt size={14} weight="fill" /> {submitLabel}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

function Comment({ c, replies = [], ctx }) {
  const { user, memberMap, isAdmin, act, members, reply, setReply } = ctx;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.body);
  const mine = c.author_id === user?.user_id;
  const assignee = memberMap[c.assignee_id];
  const canResolve = c.assignee_id && (mine || c.assignee_id === user?.user_id || isAdmin);
  const reactions = Object.entries(c.reactions || {}).filter(([, ids]) => ids.length);

  const saveEdit = async () => {
    if (!draft.trim()) return;
    await act("patch", c.comment_id, { body: draft.trim() });
    setEditing(false);
  };

  return (
    <div className="flex gap-3" data-testid={`comment-${c.comment_id}`}>
      <Avatar className="h-7 w-7 shrink-0">
        <AvatarImage src={c.author_picture} />
        <AvatarFallback className="text-[10px] bg-indigo-100 text-indigo-700">{initials(c.author_name)}</AvatarFallback>
      </Avatar>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-medium text-slate-900">{c.author_name}</span>
          <span className="text-xs text-slate-400">{timeAgo(c.created_at)}{c.edited_at ? " · edited" : ""}</span>
        </div>
        {assignee && (
          <div className={`mt-1 inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs ${c.resolved ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
            {c.resolved ? <CheckCircle size={13} weight="fill" /> : <Circle size={13} />}
            Assigned to {assignee.name || assignee.email}{c.resolved ? " · resolved" : ""}
            {canResolve && (
              <button type="button" className="ml-1 underline" onClick={() => act("patch", c.comment_id, { resolved: !c.resolved })} data-testid={`comment-resolve-${c.comment_id}`}>
                {c.resolved ? "Reopen" : "Resolve"}
              </button>
            )}
          </div>
        )}
        {editing ? (
          <div className="mt-1">
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} className="text-sm" autoFocus
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveEdit(); if (e.key === "Escape") setEditing(false); }} />
            <div className="flex gap-2 mt-1.5">
              <Button size="sm" className="h-7 bg-indigo-600 hover:bg-indigo-700" onClick={saveEdit}>Save</Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => { setEditing(false); setDraft(c.body); }}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-700 mt-0.5 whitespace-pre-wrap break-words">{renderBody(c.body)}</div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
          {reactions.map(([emoji, ids]) => (
            <button key={emoji} type="button" onClick={() => act("react", c.comment_id, { emoji })}
              title={ids.map((id) => memberMap[id]?.name || memberMap[id]?.email).filter(Boolean).join(", ")}
              className={`h-6 px-1.5 rounded-full border text-xs inline-flex items-center gap-1 ${ids.includes(user?.user_id) ? "border-indigo-300 bg-indigo-50" : "border-slate-200 bg-card"}`}>
              <span>{emoji}</span><span className="text-slate-600">{ids.length}</span>
            </button>
          ))}
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="h-6 w-6 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center" aria-label="Add reaction" data-testid={`comment-react-${c.comment_id}`}>
                <Smiley size={15} />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-1 flex gap-0.5" align="start">
              {EMOJI.map((e) => (
                <button key={e} type="button" className="h-8 w-8 rounded hover:bg-slate-100 text-lg" onClick={() => act("react", c.comment_id, { emoji: e })} aria-label={`React ${e}`}>{e}</button>
              ))}
            </PopoverContent>
          </Popover>
          {!c.parent_id && (
            <button type="button" className="text-xs text-slate-500 hover:text-indigo-600 ml-1" onClick={() => setReply(reply === c.comment_id ? null : c.comment_id)} data-testid={`comment-reply-${c.comment_id}`}>Reply</button>
          )}
          {mine && !editing && <button type="button" className="text-xs text-slate-500 hover:text-indigo-600 ml-1" onClick={() => setEditing(true)}>Edit</button>}
          {(mine || isAdmin) && (
            <button type="button" className="text-xs text-slate-500 hover:text-red-600 ml-1" data-testid={`comment-delete-${c.comment_id}`}
              onClick={() => window.confirm(replies.length ? "Delete this comment and its replies?" : "Delete this comment?") && act("delete", c.comment_id)}>Delete</button>
          )}
        </div>

        {(replies.length > 0 || reply === c.comment_id) && (
          <div className="mt-3 space-y-3 border-l-2 border-slate-100 pl-3">
            {replies.map((r) => <Comment key={r.comment_id} c={r} ctx={ctx} />)}
            {reply === c.comment_id && (
              <Composer members={members} placeholder="Write a reply…" submitLabel="Reply" autoFocus testId="reply"
                onCancel={() => setReply(null)} onSubmit={(body) => ctx.post(body, null, c.comment_id).then(() => setReply(null))} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function TaskComments({ taskId, members }) {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const [comments, setComments] = useState([]);
  const [error, setError] = useState("");
  const [reply, setReply] = useState(null);
  const base = `/orgs/${currentOrg?.org_id}/tasks/${taskId}/comments`;

  const load = useCallback(async () => {
    if (!taskId || !currentOrg) return;
    try {
      const { data } = await api.get(base);
      setComments(data); setError("");
    } catch {
      setError("Failed to load comments");
    }
  }, [taskId, currentOrg, base]);

  useEffect(() => { load(); }, [load]);

  const post = async (body, assigneeId, parentId = null) => {
    try {
      await api.post(base, { body, assignee_id: assigneeId, parent_id: parentId });
      await load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
      throw new Error("post failed");
    }
  };
  const act = async (kind, id, payload) => {
    try {
      if (kind === "patch") await api.patch(`${base}/${id}`, payload);
      if (kind === "delete") await api.delete(`${base}/${id}`);
      if (kind === "react") await api.post(`${base}/${id}/reactions`, payload);
      await load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Could not update the comment");
    }
  };

  const top = comments.filter((c) => !c.parent_id);
  const repliesOf = (id) => comments.filter((c) => c.parent_id === id);
  const ctx = {
    user, members, post, act, reply, setReply,
    memberMap: Object.fromEntries(members.map((m) => [m.user_id, m])),
    isAdmin: ["owner", "admin"].includes(currentOrg?.role),
  };

  return (
    <div className="border-t border-slate-100 pt-4 mt-4 space-y-3">
      <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-500 font-medium">
        <span>Comments</span>
        <span className="text-slate-400 normal-case tracking-normal">{comments.length}</span>
        {error && <span className="text-red-600 normal-case tracking-normal">{error}</span>}
      </div>

      <div className="space-y-4">
        {top.length === 0 && <div className="text-xs text-slate-400">No comments yet. Start the conversation.</div>}
        {top.map((c) => <Comment key={c.comment_id} c={c} replies={repliesOf(c.comment_id)} ctx={ctx} />)}
      </div>

      <Composer members={members} withAssign placeholder="Add a comment. Use @email to mention someone…"
        onSubmit={(body, assigneeId) => post(body, assigneeId)} />
    </div>
  );
}

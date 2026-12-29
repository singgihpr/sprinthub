"""Roles, guest read-only access, task detail (activity, checklist, subtasks) and the Analytics period count.

Runs against a live stack and creates throwaway users and workspaces:
    docker compose exec -T -e BASE_URL=http://localhost:8000 backend python - < backend/tests/test_roles_analytics.py
"""
import os
import uuid
from datetime import date, timedelta

import httpx

BASE = os.environ.get("BASE_URL", "http://localhost:8030").rstrip("/") + "/api"


def user(tag):
    email = f"t-{tag}-{uuid.uuid4().hex[:8]}@example.com"
    s = httpx.Client(timeout=30)
    r = s.post(f"{BASE}/auth/register", json={"email": email, "password": "secret123", "name": f"  {tag}  "})
    assert r.status_code == 200, r.text
    tok = s.post(f"{BASE}/auth/login", json={"email": email, "password": "secret123"}).json()["token"]
    s.headers["Authorization"] = f"Bearer {tok}"
    s.user_id = s.get(f"{BASE}/auth/me").json()["user_id"]
    s.email = email
    return s


def main():
    owner, admin, guest = user("owner"), user("admin"), user("guest")
    org = owner.get(f"{BASE}/orgs").json()[0]
    oid = org["org_id"]
    assert org["name"] == "owner's Workspace", org["name"]  # names are trimmed

    # Unknown roles are rejected; only owners can grant owner.
    r = owner.post(f"{BASE}/orgs/{oid}/members", json={"email": admin.email, "name": "A", "role": "superuser"})
    assert r.status_code == 422, r.status_code
    assert owner.post(f"{BASE}/orgs/{oid}/members", json={"email": admin.email, "name": "A", "role": "admin"}).is_success
    assert owner.post(f"{BASE}/orgs/{oid}/members", json={"email": guest.email, "name": "G", "role": "guest"}).is_success
    r = admin.patch(f"{BASE}/orgs/{oid}/members/{guest.user_id}", json={"role": "owner"})
    assert r.status_code == 403, r.status_code
    r = admin.patch(f"{BASE}/orgs/{oid}/members/{owner.user_id}", json={"role": "member"})
    assert r.status_code == 403, r.status_code
    r = owner.patch(f"{BASE}/orgs/{oid}/members/{owner.user_id}", json={"role": "admin"})
    assert r.status_code == 400, r.status_code  # last owner stays

    # Guest: can read and comment on its project, cannot change work.
    prj = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "P", "key": "P"}).json()["project_id"]
    assert owner.post(f"{BASE}/orgs/{oid}/projects/{prj}/members", json={"user_id": guest.user_id}).is_success
    task = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "T", "project_id": prj}).json()["task_id"]
    assert guest.get(f"{BASE}/orgs/{oid}/tasks").is_success
    assert guest.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "X", "project_id": prj}).status_code == 403
    assert guest.patch(f"{BASE}/orgs/{oid}/tasks/{task}", json={"status": "done"}).status_code == 403
    assert guest.delete(f"{BASE}/orgs/{oid}/tasks/{task}").status_code == 403
    assert guest.post(f"{BASE}/orgs/{oid}/timer/start", json={"task_id": task}).status_code == 403
    r = guest.post(f"{BASE}/orgs/{oid}/tasks/{task}/comments", json={"body": "Looks good"})
    assert r.is_success, (r.status_code, r.text)

    # Task detail panel: fields can be cleared, type changes, time entries filter by task.
    base = f"{BASE}/orgs/{oid}/tasks/{task}"
    assert owner.patch(base, json={"assignee_id": owner.user_id, "due_date": "2030-01-01", "type": "bug"}).is_success
    t = owner.patch(base, json={"assignee_id": None, "due_date": None}).json()
    assert t["assignee_id"] is None and t["due_date"] is None and t["type"] == "bug" and t["title"] == "T", t
    other = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "O", "project_id": prj}).json()["task_id"]
    for tid in (task, other):
        assert owner.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": tid, "minutes": 15}).is_success
    entries = guest.get(f"{BASE}/orgs/{oid}/time-entries", params={"task_id": task}).json()
    assert [e["task_id"] for e in entries] == [task], entries
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{other}")

    # Activity log, checklist and subtasks.
    acts = owner.get(f"{base}/activity").json()
    assert acts[0]["action"] == "created", acts
    assert any(a.get("field") == "assignee_ids" and a["new"] == [] for a in acts), acts
    owner.patch(base, json={"checklist": [{"id": "a", "text": "Write", "done": False}]})
    t = owner.patch(base, json={"checklist": [{"id": "a", "text": "Write", "done": True}]}).json()
    assert t["checklist"] == [{"id": "a", "text": "Write", "done": True}], t
    assert guest.patch(base, json={"checklist": []}).status_code == 403
    actions = [a["action"] for a in owner.get(f"{base}/activity").json()]
    assert actions[-2:] == ["checklist_added", "checklist_checked"], actions
    sub = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "S", "project_id": prj, "parent_id": task}).json()
    assert sub["parent_id"] == task
    r = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "SS", "project_id": prj, "parent_id": sub["task_id"]})
    assert r.status_code == 400, r.status_code  # one level only
    parent = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Parent", "project_id": prj}).json()["task_id"]
    child = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Child", "project_id": prj, "parent_id": parent}).json()["task_id"]
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{parent}")
    ids = [x["task_id"] for x in owner.get(f"{BASE}/orgs/{oid}/tasks").json()]
    assert parent not in ids and child not in ids, ids  # subtasks go with the parent
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{sub['task_id']}")

    # Multi-assignee, tags, watchers and notifications.
    member = user("member")
    assert owner.post(f"{BASE}/orgs/{oid}/members", json={"email": member.email, "name": "M", "role": "member"}).is_success
    assert owner.post(f"{BASE}/orgs/{oid}/projects/{prj}/members", json={"user_id": member.user_id}).is_success
    t = owner.patch(base, json={"assignee_ids": [member.user_id, owner.user_id, member.user_id, "nobody"],
                                "tags": [" Design ", "design", "QA"]}).json()
    assert t["assignee_ids"] == [member.user_id, owner.user_id] and t["assignee_id"] == member.user_id, t
    assert t["tags"] == ["design", "qa"], t["tags"]
    n = member.get(f"{BASE}/orgs/{oid}/notifications").json()
    assert n["unread"] >= 1 and any(x["activity"].get("field") == "assignee_ids" for x in n["items"]), n
    assert member.post(f"{BASE}/orgs/{oid}/notifications/read", json={}).is_success
    assert member.get(f"{BASE}/orgs/{oid}/notifications").json()["unread"] == 0
    assert guest.post(f"{base}/watch").json()["watcher_ids"].count(guest.user_id) == 1  # guests may watch
    member.post(f"{base}/comments", json={"body": "On it"})
    kinds = [x["activity"]["action"] for x in guest.get(f"{BASE}/orgs/{oid}/notifications").json()["items"]]
    assert "commented" in kinds, kinds
    assert not member.get(f"{BASE}/orgs/{oid}/notifications").json()["unread"]  # never notified of own comment
    assert guest.delete(f"{base}/watch").is_success

    # Duplicate (with subtasks), template and move to another project.
    st = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Sub", "project_id": prj, "parent_id": task}).json()
    dup = owner.post(f"{base}/duplicate").json()
    assert dup["title"] == "T (copy)" and dup["status"] == "todo" and dup["checklist"][0]["done"] is False, dup
    all_tasks = owner.get(f"{BASE}/orgs/{oid}/tasks").json()
    assert any(x.get("parent_id") == dup["task_id"] and x["title"] == "Sub" for x in all_tasks)
    tpl = owner.post(f"{BASE}/orgs/{oid}/task-templates", json={"task_id": task, "name": "Release"}).json()
    assert tpl["subtasks"] == ["Sub"] and tpl["tags"] == ["design", "qa"], tpl
    made = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "From tpl", "project_id": prj, "template_id": tpl["template_id"]}).json()
    assert [i["text"] for i in made["checklist"]] == ["Write"] and made["tags"] == ["design", "qa"], made
    prj2 = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "P2", "key": "PB"}).json()["project_id"]
    assert owner.patch(f"{BASE}/orgs/{oid}/tasks/{st['task_id']}", json={"project_id": prj2}).status_code == 400
    moved = owner.patch(f"{BASE}/orgs/{oid}/tasks/{dup['task_id']}", json={"project_id": prj2}).json()
    assert moved["project_id"] == prj2 and moved["sprint_id"] is None
    all_tasks = owner.get(f"{BASE}/orgs/{oid}/tasks").json()
    assert all(x["project_id"] == prj2 for x in all_tasks if x.get("parent_id") == dup["task_id"])
    for x in (dup["task_id"], made["task_id"], st["task_id"]):
        owner.delete(f"{BASE}/orgs/{oid}/tasks/{x}")
    owner.delete(f"{BASE}/orgs/{oid}/task-templates/{tpl['template_id']}")

    # Dependencies: no self-wait, no cycles, cleaned up when a task is deleted.
    a1 = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "A1", "project_id": prj}).json()["task_id"]
    a2 = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "A2", "project_id": prj}).json()["task_id"]
    dep = lambda w, d: owner.post(f"{BASE}/orgs/{oid}/tasks/{w}/dependencies", json={"depends_on": d})
    assert dep(a2, a1).json()["blocked_by"] == [a1]
    assert dep(a1, a2).status_code == 400 and dep(a1, a1).status_code == 400
    assert guest.post(f"{BASE}/orgs/{oid}/tasks/{a2}/dependencies", json={"depends_on": task}).status_code == 403
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{a1}")
    assert [x for x in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if x["task_id"] == a2][0]["blocked_by"] == []
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{a2}")

    # Comments: replies, assigned comments, reactions, edit and delete rights.
    cbase = f"{base}/comments"
    top = owner.post(cbase, json={"body": "Please review", "assignee_id": member.user_id}).json()
    kinds = [x["activity"]["action"] for x in member.get(f"{BASE}/orgs/{oid}/notifications").json()["items"]]
    assert "comment_assigned" in kinds, kinds
    rep = member.post(cbase, json={"body": "Done", "parent_id": top["comment_id"]}).json()
    deep = guest.post(cbase, json={"body": "+1", "parent_id": rep["comment_id"]}).json()
    assert rep["parent_id"] == deep["parent_id"] == top["comment_id"]  # one level of replies
    assert member.patch(f"{cbase}/{top['comment_id']}", json={"resolved": True}).json()["resolved"] is True
    assert guest.patch(f"{cbase}/{top['comment_id']}", json={"resolved": False}).status_code == 403
    assert member.patch(f"{cbase}/{top['comment_id']}", json={"body": "hijack"}).status_code == 403
    assert owner.patch(f"{cbase}/{top['comment_id']}", json={"body": "Please review v2"}).json()["edited_at"]
    r = guest.post(f"{cbase}/{top['comment_id']}/reactions", json={"emoji": "👍"}).json()
    assert r["reactions"]["👍"] == [guest.user_id]
    assert guest.post(f"{cbase}/{top['comment_id']}/reactions", json={"emoji": "👍"}).json()["reactions"]["👍"] == []
    assert guest.post(f"{cbase}/{top['comment_id']}/reactions", json={"emoji": "💩"}).status_code == 422
    assert guest.delete(f"{cbase}/{top['comment_id']}").status_code == 403
    assert owner.delete(f"{cbase}/{top['comment_id']}").is_success
    left = [c["comment_id"] for c in owner.get(cbase).json()]
    assert top["comment_id"] not in left and rep["comment_id"] not in left  # replies go too

    # Custom statuses per project, custom fields and sprint points (own project, so other checks are untouched).
    pc = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "Custom", "key": "CU"}).json()["project_id"]
    pbase = f"{BASE}/orgs/{oid}/projects/{pc}"
    old = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Old", "project_id": pc}).json()
    assert old["status"] == "todo" and old["status_category"] == "todo"
    flow = [{"key": "backlog", "label": "Backlog", "color": "#94A3B8", "category": "todo"},
            {"key": "doing", "label": "Doing", "color": "#3B82F6", "category": "active"},
            {"key": "shipped", "label": "Shipped", "color": "#10B981", "category": "done"}]
    assert owner.patch(pbase, json={"statuses": flow[:2]}).status_code == 400  # needs a done status
    assert owner.patch(pbase, json={"statuses": flow}).is_success
    tasks_now = {x["task_id"]: x for x in owner.get(f"{BASE}/orgs/{oid}/tasks").json()}
    assert tasks_now[old["task_id"]]["status"] == "backlog"  # removed status moved within its category
    assert owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "N", "project_id": pc}).json()["status"] == "backlog"
    assert owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "X", "project_id": pc, "status": "todo"}).status_code == 400
    before = owner.get(f"{BASE}/orgs/{oid}/analytics").json()["completed_tasks"]
    done = owner.patch(f"{BASE}/orgs/{oid}/tasks/{old['task_id']}", json={"status": "shipped"}).json()
    assert done["status_category"] == "done" and done["completed_at"], done
    a2 = owner.get(f"{BASE}/orgs/{oid}/analytics").json()
    assert a2["completed_tasks"] == before + 1 and a2["statuses"]["shipped"]["label"] == "Shipped", a2["statuses"]
    reopened = owner.patch(f"{BASE}/orgs/{oid}/tasks/{old['task_id']}", json={"status": "doing"}).json()
    assert reopened["completed_at"] is None
    fields = [{"id": "budget", "name": "Budget", "type": "number"},
              {"id": "env", "name": "Env", "type": "select", "options": ["staging", "prod"]}]
    assert owner.patch(pbase, json={"custom_fields": fields}).is_success
    tb = f"{BASE}/orgs/{oid}/tasks/{old['task_id']}"
    t = owner.patch(tb, json={"custom_values": {"budget": "12.5", "env": "prod"}, "points": 5}).json()
    assert t["custom_values"] == {"budget": 12.5, "env": "prod"} and t["points"] == 5, t
    assert owner.patch(tb, json={"custom_values": {"env": "dev"}}).status_code == 400
    assert owner.patch(tb, json={"custom_values": {"nope": 1}}).status_code == 400
    t = owner.patch(tb, json={"custom_values": {"budget": None}, "points": None}).json()
    assert t["custom_values"] == {"budget": None, "env": "prod"} and t["points"] is None, t
    owner.patch(pbase, json={"custom_fields": fields[:1]})
    t = [x for x in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if x["task_id"] == old["task_id"]][0]
    assert "env" not in t["custom_values"], t  # removed field's values are dropped
    moved = owner.patch(tb, json={"project_id": prj}).json()
    assert moved["status"] == "in_progress" and moved["custom_values"] == {}, moved  # "doing" -> first active status
    owner.delete(tb)
    for x in owner.get(f"{BASE}/orgs/{oid}/tasks").json():
        if x["project_id"] == pc:
            owner.delete(f"{BASE}/orgs/{oid}/tasks/{x['task_id']}")

    # Attachments: upload, list, download, rights, and removal with the task.
    att_task = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Files", "project_id": prj}).json()["task_id"]
    abase = f"{BASE}/orgs/{oid}/tasks/{att_task}/attachments"
    up = owner.post(abase, files={"file": ("../../etc/notes.txt", b"hello", "text/plain")}).json()
    assert up["filename"] == "notes.txt" and up["size"] == 5, up
    img = member.post(abase, files={"file": ("pic.png", b"\x89PNG fake", "image/png")}).json()
    assert [a["attachment_id"] for a in guest.get(abase).json()] == [img["attachment_id"], up["attachment_id"]]
    r = guest.get(f"{abase}/{up['attachment_id']}")
    assert r.content == b"hello" and r.headers["content-disposition"].startswith("attachment"), r.headers
    assert r.headers["content-type"] == "application/octet-stream" and r.headers["x-content-type-options"] == "nosniff"
    assert guest.get(f"{abase}/{img['attachment_id']}").headers["content-disposition"].startswith("inline")
    assert guest.post(abase, files={"file": ("g.txt", b"x", "text/plain")}).status_code == 403
    assert member.delete(f"{abase}/{up['attachment_id']}").status_code == 403  # not the uploader
    assert owner.post(abase, files={"file": ("empty.txt", b"", "text/plain")}).status_code == 400
    big = owner.post(abase, files={"file": ("big.bin", b"0" * (25 * 1024 * 1024 + 1), "application/octet-stream")})
    assert big.status_code == 413, big.status_code
    assert member.delete(f"{abase}/{img['attachment_id']}").is_success
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{att_task}")
    assert owner.get(f"{abase}/{up['attachment_id']}").status_code == 404

    # Recurring: the next occurrence copies the latest task of the series.
    import time, datetime as dt
    from zoneinfo import ZoneInfo
    today = dt.datetime.now(ZoneInfo("Asia/Jakarta")).date()
    rec = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Standup", "project_id": prj, "repeat": "daily",
                     "start_date": (today - dt.timedelta(days=1)).isoformat()}).json()
    owner.patch(f"{BASE}/orgs/{oid}/tasks/{rec['task_id']}", json={
        "title": "Daily standup", "tags": ["meeting"], "assignee_ids": [member.user_id], "points": 1,
        "checklist": [{"id": "c1", "text": "Blockers", "done": True}]})
    cron = httpx.post(f"{BASE}/cron/spawn-recurring", headers={
        "Authorization": f"Bearer {os.environ['WEBHOOK_CRON_SECRET']}", "X-Webhook-Id": f"test-{rec['task_id']}"})
    assert cron.json().get("queued"), cron.text
    for _ in range(20):
        series = [t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t.get("recurring_id") == rec["recurring_id"]]
        if len(series) > 1:
            break
        time.sleep(0.5)
    new = next(t for t in series if t["task_id"] != rec["task_id"])
    assert new["start_date"] == today.isoformat() and new["title"] == "Daily standup", new
    assert new["tags"] == ["meeting"] and new["assignee_ids"] == [member.user_id] and new["points"] == 1, new
    assert [(i["text"], i["done"]) for i in new["checklist"]] == [("Blockers", False)], new["checklist"]
    owner.delete(f"{BASE}/orgs/{oid}/recurring/{rec['recurring_id']}")

    # Time tracking: switching timers saves the first one; entries can be edited and deleted.
    tA = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Timer A", "project_id": prj}).json()["task_id"]
    tB = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Timer B", "project_id": prj}).json()["task_id"]
    owner.post(f"{BASE}/orgs/{oid}/timer/start", json={"task_id": tA})
    assert owner.post(f"{BASE}/orgs/{oid}/timer/start", json={"task_id": tA}).json()["stopped"] is None  # same task: keeps running
    sw = owner.post(f"{BASE}/orgs/{oid}/timer/start", json={"task_id": tB}).json()
    assert sw["task_id"] == tB and sw["stopped"]["task_id"] == tA and sw["stopped"]["minutes"] == 1, sw
    tlist = lambda tid: owner.get(f"{BASE}/orgs/{oid}/time-entries", params={"task_id": tid}).json()
    logged = lambda tid: next(t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t["task_id"] == tid)["logged_minutes"]
    assert len(tlist(tA)) == 1 and logged(tA) == 1
    assert owner.post(f"{BASE}/orgs/{oid}/timer/stop").json()["task_id"] == tB
    e = owner.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": tA, "minutes": 90, "date": "2026-01-05"}).json()
    assert e["date"] == "2026-01-05" and logged(tA) == 91
    for bad in ({"minutes": 0}, {"minutes": -5}, {"date": "05/01/2026"}):
        assert owner.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": tA, "minutes": 10, **bad}).status_code == 422, bad
    assert member.patch(f"{BASE}/orgs/{oid}/time-entries/{e['entry_id']}", json={"minutes": 5}).status_code == 403
    assert owner.patch(f"{BASE}/orgs/{oid}/time-entries/{e['entry_id']}", json={"minutes": 30, "note": "fixed"}).json()["minutes"] == 30
    assert logged(tA) == 31
    assert owner.delete(f"{BASE}/orgs/{oid}/time-entries/{e['entry_id']}").is_success and logged(tA) == 1
    acts = [a["action"] for a in owner.get(f"{BASE}/orgs/{oid}/tasks/{tA}/activity").json()]
    assert acts.count("time_logged") == 2 and "time_updated" in acts and "time_deleted" in acts, acts
    # Timesheet: a date range, members see only their own time.
    assert owner.post(f"{BASE}/orgs/{oid}/projects/{prj}/members", json={"user_id": member.user_id}).status_code in (200, 400)
    owner.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": tA, "minutes": 60, "date": "2026-02-02"})
    member.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": tA, "minutes": 15, "date": "2026-02-03"})
    owner.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": tA, "minutes": 5, "date": "2026-03-01"})
    ts = lambda who, **p: who.get(f"{BASE}/orgs/{oid}/timesheet", params={"start": "2026-02-01", "end": "2026-02-28", **p})
    rows = ts(owner).json()
    assert sorted((r["date"], r["minutes"], r["task_title"]) for r in rows) == [("2026-02-02", 60, "Timer A"), ("2026-02-03", 15, "Timer A")], rows
    assert [r["minutes"] for r in ts(owner, user_id=member.user_id).json()] == [15]
    assert [r["user_id"] for r in ts(member).json()] == [member.user_id]
    assert ts(guest).status_code == 403
    assert owner.get(f"{BASE}/orgs/{oid}/timesheet", params={"start": "2025-01-01", "end": "2026-12-31"}).status_code == 400
    # Project report: analytics for one project, with overdue tasks.
    other = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "Other", "key": "OTH"}).json()["project_id"]
    owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Late", "project_id": other, "due_date": "2026-01-10"})
    owner.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": tA, "minutes": 7, "date": "2026-01-20"})
    one = owner.get(f"{BASE}/orgs/{oid}/analytics", params={"start": "2026-01-01", "end": date.today().isoformat(), "project_id": other}).json()
    assert one["total_tasks"] == 1 and one["overdue_tasks"] == 1 and one["total_logged_minutes"] == 0, one
    assert owner.get(f"{BASE}/orgs/{oid}/analytics", params={"start": "2026-01-01", "end": date.today().isoformat(), "project_id": prj}).json()["total_logged_minutes"] >= 7
    assert guest.get(f"{BASE}/orgs/{oid}/analytics", params={"project_id": other}).status_code == 403
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{tA}"); owner.delete(f"{BASE}/orgs/{oid}/tasks/{tB}")

    # My Work: open comments assigned to me.
    mw = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Review me", "project_id": prj}).json()["task_id"]
    c1 = owner.post(f"{BASE}/orgs/{oid}/tasks/{mw}/comments", json={"body": "Please check", "assignee_id": admin.user_id}).json()
    mine = admin.get(f"{BASE}/orgs/{oid}/my-comments").json()
    assert [(c["comment_id"], c["task_title"]) for c in mine] == [(c1["comment_id"], "Review me")], mine
    admin.patch(f"{BASE}/orgs/{oid}/tasks/{mw}/comments/{c1['comment_id']}", json={"resolved": True})
    assert admin.get(f"{BASE}/orgs/{oid}/my-comments").json() == []
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{mw}")

    # Bulk edit: one change for many tasks, errors per task.
    b1 = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Bulk 1", "project_id": prj}).json()["task_id"]
    b2 = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Bulk 2", "project_id": prj, "assignee_ids": [owner.user_id]}).json()["task_id"]
    b3 = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Bulk 3", "project_id": pc}).json()["task_id"]  # custom statuses
    bulk = f"{BASE}/orgs/{oid}/bulk/tasks"
    r = owner.post(bulk, json={"task_ids": [b1, b2, b3], "status": "in_progress", "priority": "high", "due_date": "2026-05-01",
                               "add_assignee_ids": [admin.user_id], "remove_assignee_ids": [owner.user_id]}).json()
    assert r["updated"] == [b1, b2] and [e["task_id"] for e in r["errors"]] == [b3], r
    got = {t["task_id"]: t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json()}
    assert all(got[i]["status"] == "in_progress" and got[i]["priority"] == "high" and got[i]["due_date"] == "2026-05-01"
               and got[i]["assignee_ids"] == [admin.user_id] for i in (b1, b2)), [got[b1], got[b2]]
    assert got[b3]["status"] != "in_progress"
    assert any(a["action"] == "updated" and a.get("field") == "priority" for a in owner.get(f"{BASE}/orgs/{oid}/tasks/{b1}/activity").json())
    assert guest.post(bulk, json={"task_ids": [b1], "priority": "low"}).status_code == 403
    owner.post(bulk, json={"task_ids": [b1], "due_date": ""})
    assert next(t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t["task_id"] == b1)["due_date"] is None
    # Inbox: assigned tab, and deadline reminders once per task and day.
    assigned = admin.get(f"{BASE}/orgs/{oid}/notifications", params={"kind": "assigned"}).json()["items"]
    assert {n["task_id"] for n in assigned} >= {b1, b2}, assigned
    today_wib = dt.datetime.now(ZoneInfo("Asia/Jakarta")).date()
    owner.post(bulk, json={"task_ids": [b2], "due_date": today_wib.isoformat()})
    cron_hdr = {"Authorization": f"Bearer {os.environ['WEBHOOK_CRON_SECRET']}"}
    for run in ("a", "b"):  # a second run (new id) must not repeat reminders
        assert httpx.post(f"{BASE}/cron/due-reminders", headers={**cron_hdr, "X-Webhook-Id": f"due-{b2}-{run}"}).json()["ok"]
    due = [n for n in admin.get(f"{BASE}/orgs/{oid}/notifications", params={"kind": "deadline"}).json()["items"] if n["task_id"] == b2]
    assert len(due) == 1 and due[0]["activity"] == {"action": "due_soon", "when": "today", "due": today_wib.isoformat()}, due
    page1 = admin.get(f"{BASE}/orgs/{oid}/notifications", params={"limit": 1}).json()
    assert len(page1["items"]) == 1 and page1["next_before"]
    r = owner.post(f"{bulk}/delete", json={"task_ids": [b1, b2, b3]}).json()
    assert r["deleted"] == [b1, b2, b3] and not r["errors"], r

    # Saved views: private unless shared; only the owner changes or deletes them.
    vs = f"{BASE}/orgs/{oid}/views"
    mine = owner.post(vs, json={"name": "My open", "state": {"view": "board", "assignee": "me", "junk": 1}}).json()
    assert mine["state"] == {"view": "board", "assignee": "me"}, mine
    team = owner.post(vs, json={"name": "Team board", "shared": True, "state": {"view": "board"}}).json()
    seen = [v["view_id"] for v in admin.get(vs).json()]
    assert team["view_id"] in seen and mine["view_id"] not in seen
    assert admin.patch(f"{vs}/{team['view_id']}", json={"name": "X"}).status_code == 403
    assert admin.delete(f"{vs}/{mine['view_id']}").status_code == 404
    assert guest.post(vs, json={"name": "G", "shared": True}).status_code == 403
    assert guest.post(vs, json={"name": "G"}).is_success
    assert owner.patch(f"{vs}/{mine['view_id']}", json={"shared": True}).json()["shared"] is True
    for v in (mine, team):
        assert owner.delete(f"{vs}/{v['view_id']}").is_success

    # Docs: workspace and project docs, nesting, guests read only flagged docs, revisions.
    dbase = f"{BASE}/orgs/{oid}/docs"
    ws_doc = owner.post(dbase, json={"title": "Handbook", "body": "<p>Hi</p>"}).json()
    spec = owner.post(dbase, json={"title": "Spec", "project_id": prj, "body": "<p>v1</p>"}).json()
    child_doc = owner.post(dbase, json={"title": "API", "project_id": prj, "parent_id": spec["doc_id"]}).json()
    secret = owner.post(dbase, json={"title": "Secret", "project_id": pc}).json()
    assert owner.post(dbase, json={"title": "Bad", "project_id": pc, "parent_id": spec["doc_id"]}).status_code == 400
    assert guest.post(dbase, json={"title": "G", "project_id": prj}).status_code == 403
    assert {d["doc_id"] for d in guest.get(dbase).json()} == set()
    owner.patch(f"{dbase}/{spec['doc_id']}", json={"guest_visible": True})
    assert [d["doc_id"] for d in guest.get(dbase).json()] == [spec["doc_id"]]
    assert guest.get(f"{dbase}/{ws_doc['doc_id']}").status_code == 404
    assert guest.patch(f"{dbase}/{spec['doc_id']}", json={"body": "<p>x</p>"}).status_code == 403
    seen = {d["doc_id"] for d in member.get(dbase).json()}
    assert {ws_doc["doc_id"], spec["doc_id"], child_doc["doc_id"]} <= seen and secret["doc_id"] not in seen
    assert "body" not in member.get(dbase).json()[0]
    assert owner.patch(f"{dbase}/{spec['doc_id']}", json={"parent_id": child_doc["doc_id"]}).status_code == 400  # no loops
    cur = owner.get(f"{dbase}/{spec['doc_id']}").json()
    v2 = member.patch(f"{dbase}/{spec['doc_id']}", json={"body": "<p>v2</p>", "base_updated_at": cur["updated_at"], "task_ids": [task, "nope"]}).json()
    assert v2["body"] == "<p>v2</p>" and v2["task_ids"] == [task]
    assert owner.patch(f"{dbase}/{spec['doc_id']}", json={"body": "<p>mine</p>", "base_updated_at": cur["updated_at"]}).status_code == 409
    assert [d["doc_id"] for d in owner.get(dbase, params={"task_id": task}).json()] == [spec["doc_id"]]
    # Doc attachments: readers list and open them, guests cannot upload, uploader or admin deletes.
    da = f"{dbase}/{spec['doc_id']}/attachments"
    pdf = b"%PDF-1.4 doc attachment"
    att = owner.post(da, files={"file": ("spec.pdf", pdf, "application/pdf")}).json()
    assert att["doc_id"] == spec["doc_id"] and att["task_id"] is None and att["size"] == len(pdf), att
    assert [x["attachment_id"] for x in guest.get(da).json()] == [att["attachment_id"]]
    assert guest.get(f"{da}/{att['attachment_id']}").content == pdf
    assert guest.post(da, files={"file": ("g.txt", b"x", "text/plain")}).status_code == 403
    assert guest.get(f"{dbase}/{ws_doc['doc_id']}/attachments").status_code == 404
    assert member.delete(f"{da}/{att['attachment_id']}").status_code == 403
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/{task}/attachments/{att['attachment_id']}").status_code == 404
    mine_att = member.post(da, files={"file": ("m.txt", b"mine", "text/plain")}).json()
    assert member.delete(f"{da}/{mine_att['attachment_id']}").is_success
    # Repository: folders, files uploaded into Docs, restricted items and the all-files list.
    folder = owner.post(dbase, json={"title": "Kontrak", "kind": "folder", "project_id": prj}).json()
    assert folder["kind"] == "folder" and owner.get(f"{dbase}/{folder['doc_id']}/revisions").json() == []
    blob = b"contract bytes"
    up = owner.post(f"{dbase}/upload", files={"file": ("kontrak.docx", blob, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
                    data={"project_id": prj, "parent_id": folder["doc_id"]}).json()
    assert up["kind"] == "file" and up["title"] == "kontrak.docx" and up["parent_id"] == folder["doc_id"], up
    fa = f"{dbase}/{up['doc_id']}/attachments/{up['file']['attachment_id']}"
    assert member.get(fa).content == blob
    assert owner.post(dbase, json={"title": "Under a file", "project_id": prj, "parent_id": up["doc_id"]}).status_code == 400
    assert guest.post(f"{dbase}/upload", files={"file": ("g.txt", b"x", "text/plain")}).status_code == 403
    assert member.delete(f"{dbase}/{up['doc_id']}").status_code == 403  # only the uploader or an admin
    owner.patch(f"{dbase}/{folder['doc_id']}", json={"allowed_user_ids": []})  # restricted to the owner (added automatically)
    assert owner.get(f"{dbase}/{folder['doc_id']}").json()["allowed_user_ids"] == [owner.user_id]
    member_ids = {d["doc_id"] for d in member.get(dbase).json()}
    assert folder["doc_id"] not in member_ids and up["doc_id"] not in member_ids
    assert member.get(f"{dbase}/{up['doc_id']}").status_code == 404 and member.get(fa).status_code == 404
    assert admin.get(f"{dbase}/{up['doc_id']}").is_success
    owner.patch(f"{dbase}/{folder['doc_id']}", json={"allowed_user_ids": [member.user_id]})
    assert member.get(f"{dbase}/{up['doc_id']}").is_success
    owner.patch(f"{dbase}/{folder['doc_id']}", json={"restricted": False})
    assert owner.get(f"{dbase}/{folder['doc_id']}").json()["allowed_user_ids"] is None
    t_att = owner.post(f"{BASE}/orgs/{oid}/tasks/{task}/attachments", files={"file": ("task.png", b"png", "image/png")}).json()
    files = {f["attachment_id"]: f for f in member.get(f"{BASE}/orgs/{oid}/files").json()}
    assert files[t_att["attachment_id"]]["source"]["type"] == "task" and files[t_att["attachment_id"]]["source"]["id"] == task
    assert files[up["file"]["attachment_id"]]["source"] == {"type": "file", "id": up["doc_id"], "title": "kontrak.docx", "path": ["Kontrak"]}
    assert files[att["attachment_id"]]["source"]["type"] == "page"
    gfiles = {f["attachment_id"] for f in guest.get(f"{BASE}/orgs/{oid}/files").json()}
    assert att["attachment_id"] in gfiles and up["file"]["attachment_id"] not in gfiles  # spec is guest visible, the upload is not
    assert owner.delete(f"{dbase}/{up['doc_id']}").is_success and owner.get(fa).status_code == 404
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{task}/attachments/{t_att['attachment_id']}")
    owner.delete(f"{dbase}/{folder['doc_id']}")
    revs = owner.get(f"{dbase}/{spec['doc_id']}/revisions").json()
    assert [r["body"] for r in revs] == ["<p>v2</p>", "<p>v1</p>"], revs
    assert owner.post(f"{dbase}/{spec['doc_id']}/restore/{revs[1]['revision_id']}").json()["body"] == "<p>v1</p>"
    owner.patch(f"{dbase}/{spec['doc_id']}", json={"project_id": prj2})  # the sub-doc moves along
    assert owner.get(f"{dbase}/{child_doc['doc_id']}").json()["project_id"] == prj2
    assert owner.delete(f"{dbase}/{spec['doc_id']}").is_success
    assert owner.get(f"{da}/{att['attachment_id']}").status_code == 404
    assert owner.get(f"{dbase}/{child_doc['doc_id']}").json()["parent_id"] is None
    acts = [a["action"] for a in owner.get(f"{BASE}/orgs/{oid}/activity").json()["items"] if a.get("doc_id")]
    assert {"doc_created", "doc_updated", "doc_deleted", "doc_restored"} <= set(acts), acts
    for d in (ws_doc, child_doc, secret):
        owner.delete(f"{dbase}/{d['doc_id']}")

    # Task keys: numbered per project; a moved task keeps its old key working.
    gh = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "Git", "key": "GH"}).json()["project_id"]
    k1 = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "K1", "project_id": gh}).json()
    k2 = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "K2", "project_id": gh}).json()
    assert (k1["number"], k2["number"]) == (1, 2), (k1.get("number"), k2.get("number"))
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/by-key/gh-2").json()["task_id"] == k2["task_id"]
    mv = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Mover", "project_id": gh}).json()
    owner.patch(f"{BASE}/orgs/{oid}/tasks/{mv['task_id']}", json={"project_id": prj2})
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/by-key/GH-3").json()["project_id"] == prj2
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/by-key/GH-99").status_code == 404

    # GitHub / GitLab webhooks.
    import hmac as _hmac, hashlib as _hashlib, json as _json
    ig = f"{BASE}/orgs/{oid}/integrations"
    assert member.get(ig).status_code == 403
    hook = f"{BASE}/integrations/github/{oid}"
    assert httpx.post(hook, content=b"{}").status_code == 404  # not enabled
    secret_ = owner.post(f"{ig}/secret").json()["secret"]
    assert owner.patch(ig, json={"enabled": True}).json() == {"enabled": True, "has_secret": True, "auto_progress": True, "auto_done": True}
    def gh_send(event, payload, delivery):
        raw = _json.dumps(payload).encode()
        sig = "sha256=" + _hmac.new(secret_.encode(), raw, _hashlib.sha256).hexdigest()
        return httpx.post(hook, content=raw, headers={"X-GitHub-Event": event, "X-GitHub-Delivery": delivery, "X-Hub-Signature-256": sig})
    assert httpx.post(hook, content=b"{}", headers={"X-GitHub-Event": "push", "X-Hub-Signature-256": "sha256=bad"}).status_code == 401
    repo = {"full_name": "acme/web", "html_url": "https://github.com/acme/web", "default_branch": "main"}
    pr = {"action": "opened", "repository": repo, "pull_request": {"number": 7, "title": "GH-1 login page", "body": "Fixes GH-1",
          "html_url": "https://github.com/acme/web/pull/7", "state": "open", "merged": False, "head": {"ref": "feature/gh-1"}, "user": {"login": "dev"}}}
    assert gh_send("pull_request", pr, f"d1-{oid}").json() == {"ok": True}
    assert gh_send("pull_request", pr, f"d1-{oid}").json().get("duplicate") is True
    t1 = owner.get(f"{BASE}/orgs/{oid}/tasks/by-key/GH-1").json()
    assert t1["status_category"] == "active", t1["status"]
    links = owner.get(f"{BASE}/orgs/{oid}/tasks/{k1['task_id']}/links").json()
    assert [(l["kind"], l["state"]) for l in links] == [("pr", "open")], links
    pr["pull_request"].update(state="closed", merged=True)
    gh_send("pull_request", pr, f"d2-{oid}")
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/by-key/GH-1").json()["status_category"] == "done"
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/{k1['task_id']}/links").json()[0]["state"] == "merged"
    acts = owner.get(f"{BASE}/orgs/{oid}/tasks/{k1['task_id']}/activity").json()
    assert any(a.get("actor_name") == "GitHub" and a.get("new") == "done" for a in acts), acts
    # GitLab push to main with "closes" moves GH-2 to done; a key of another workspace does nothing.
    lab = f"{BASE}/integrations/gitlab/{oid}"
    push = {"ref": "refs/heads/main", "project": {"path_with_namespace": "acme/api", "web_url": "https://gitlab.com/acme/api", "default_branch": "main"},
            "commits": [{"id": "abc123def4567890", "message": "Add API\n\ncloses gh-2", "url": "https://gitlab.com/acme/api/-/commit/abc123",
                         "author": {"name": "Dev"}, "timestamp": "2026-12-13T10:00:00Z"}]}
    assert httpx.post(lab, json=push, headers={"X-Gitlab-Token": "wrong", "X-Gitlab-Event": "Push Hook"}).status_code == 401
    assert httpx.post(lab, json=push, headers={"X-Gitlab-Token": secret_, "X-Gitlab-Event": "Push Hook", "X-Gitlab-Event-UUID": f"g1-{oid}"}).json() == {"ok": True}
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/by-key/GH-2").json()["status_category"] == "done"
    assert owner.get(f"{BASE}/orgs/{oid}/tasks/{k2['task_id']}/links").json()[0]["kind"] == "commit"
    owner.patch(ig, json={"enabled": False})
    assert httpx.post(lab, json=push, headers={"X-Gitlab-Token": secret_, "X-Gitlab-Event": "Push Hook"}).status_code == 404

    # Import: Excel with mapping, Jira and ClickUp CSV, Trello JSON.
    import io as _io, openpyxl as _xl
    imp = f"{BASE}/orgs/{oid}/import"
    def send(kind, name, data, **form):
        return owner.post(f"{imp}/{kind}", files={"file": (name, data)}, data=form)
    wb = _xl.Workbook(); ws = wb.active
    ws.append(["Judul", "Status", "Prioritas", "Penanggung jawab", "Tenggat", "Labels", "Estimasi (jam)", "Induk"])
    ws.append(["Login page", "In Progress", "High", admin.email, date(2026, 12, 20), "web, ui", 4, None])
    ws.append(["Login form", "Selesai", "low", "nobody", "20/12/2026", None, None, "Login page"])
    ws.append([None, "To Do", None, None, None, None, None, None])
    ws.append(["Bad date", None, None, None, "someday", None, None, None])
    buf = _io.BytesIO(); wb.save(buf); xlsx = buf.getvalue()
    pv = send("preview", "tasks.xlsx", xlsx, source="excel", project_id=prj2).json()
    assert pv["mapping"]["title"] == "Judul" and pv["mapping"]["parent"] == "Induk", pv["mapping"]
    assert pv["count"] == 2 and [x["row"] for x in pv["skipped"]] == [4, 5], pv
    assert {x["value"]: x["status"] for x in pv["statuses"]} == {"In Progress": "in_progress", "Selesai": "done"}, pv["statuses"]
    assert any("nobody" in w for w in pv["warnings"]), pv["warnings"]
    assert member.post(f"{imp}/preview", files={"file": ("t.xlsx", xlsx)}, data={"source": "excel"}).status_code == 403
    assert owner.get(f"{BASE}/orgs/{oid}/tasks", params={"project_id": prj2}).is_success
    r = send("commit", "tasks.xlsx", xlsx, source="excel", new_project_name="Imported", new_project_key="IMP").json()
    assert r["created"] == 2, r
    got = {t["title"]: t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t["project_id"] == r["project_id"]}
    page, form_ = got["Login page"], got["Login form"]
    assert (page["number"], page["status"], page["priority"], page["assignee_ids"], page["due_date"], page["tags"], page["estimate_hours"]) == \
        (1, "in_progress", "high", [admin.user_id], "2026-12-20", ["web", "ui"], 4), page
    assert form_["parent_id"] == page["task_id"] and form_["status"] == "done" and form_["completed_at"], form_
    assert send("commit", "x.xlsx", xlsx, source="excel", new_project_name="X", new_project_key="bad key").status_code == 400
    # Jira CSV: repeated Labels columns, seconds as estimate, parent by issue id.
    jira = ("Summary,Issue key,Issue id,Parent id,Issue Type,Status,Priority,Assignee,Due Date,Labels,Labels,Original Estimate\n"
            "Checkout,SHOP-1,10001,,Story,Done,Highest,admin,13/Dec/26 10:00 AM,pay,web,7200\n"
            "Card form,SHOP-2,10002,10001,Sub-task,In Review,Low,,,,,\n").encode()
    r = send("commit", "jira.csv", jira, source="jira", project_id=prj2).json()
    assert r["created"] == 2 and not r["skipped"], r
    got = {t["title"]: t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t["project_id"] == prj2}
    co = got["Checkout"]
    assert (co["type"], co["priority"], co["status_category"], co["tags"], co["estimate_hours"], co["due_date"], co["assignee_ids"]) == \
        ("story", "urgent", "done", ["pay", "web"], 2, "2026-12-13", [admin.user_id]), co
    assert got["Card form"]["parent_id"] == co["task_id"]
    # ClickUp CSV with ; and millisecond dates.
    cu = "Task Name;Status;Priority;Due Date;Tags\nWrite docs;in progress;2;1797120000000;docs\n".encode()
    r = send("commit", "clickup.csv", cu, source="clickup", project_id=prj2).json()
    assert r["created"] == 1, r
    wd = next(t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t["title"] == "Write docs")
    assert (wd["status_category"], wd["priority"], wd["due_date"]) == ("active", "high", "2026-12-13"), wd
    # Trello JSON: list = status, closed cards and archived lists skipped, checklists kept.
    import json as _js
    board = {"lists": [{"id": "l1", "name": "Doing"}, {"id": "l2", "name": "Old", "closed": True}],
             "members": [{"id": "m1", "fullName": "admin"}], "labels": [{"id": "b1", "name": "Bug"}],
             "checklists": [{"id": "c1", "checkItems": [{"name": "step one"}, {"name": "step two"}]}],
             "cards": [{"name": "Fix <b>bug</b>", "desc": "<script>x</script>", "idList": "l1", "idMembers": ["m1"], "idLabels": ["b1"], "idChecklists": ["c1"], "due": "2026-12-31T12:00:00.000Z"},
                       {"name": "Closed", "idList": "l1", "closed": True}, {"name": "Archived list", "idList": "l2"}]}
    r = send("commit", "board.json", _js.dumps(board).encode(), source="trello", project_id=prj2).json()
    assert r["created"] == 1, r
    tb = next(t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t["title"] == "Fix <b>bug</b>")
    assert (tb["status"], tb["assignee_ids"], tb["tags"], [i["text"] for i in tb["checklist"]], tb["due_date"]) == \
        ("in_progress", [admin.user_id], ["bug"], ["step one", "step two"], "2026-12-31"), tb
    assert tb["description"] == "<p>&lt;script&gt;x&lt;/script&gt;</p>", tb["description"]
    assert send("preview", "board.json", b"[]", source="trello").status_code == 400
    assert send("preview", "a.pdf", b"x", source="excel").status_code == 400
    big = "Title\n" + "".join(f"t{i}\n" for i in range(2001))
    assert send("preview", "big.csv", big.encode(), source="excel").status_code == 400
    acts = owner.get(f"{BASE}/orgs/{oid}/activity").json()
    acts = acts.get("items", acts) if isinstance(acts, dict) else acts
    assert any(x["action"] == "imported" for x in acts), [x["action"] for x in acts][:10]
    assert owner.get(f"{imp}/template").headers["content-type"].startswith("application/vnd.openxmlformats")

    # Leaderboard: priority points, on-time bonus, a point per logged hour, badges; guests refused.
    lb_prj = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "Board", "key": "LB"}).json()["project_id"]
    owner.post(f"{BASE}/orgs/{oid}/projects/{lb_prj}/members", json={"user_id": member.user_id})
    tomorrow, yesterday = (date.today() + timedelta(days=1)).isoformat(), (date.today() - timedelta(days=1)).isoformat()
    def finish(who, prio, due=None):
        t = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": f"lb {prio}", "project_id": lb_prj, "priority": prio,
                                                        "assignee_ids": [who.user_id], "due_date": due}).json()
        assert owner.patch(f"{BASE}/orgs/{oid}/tasks/{t['task_id']}", json={"status": "done"}).is_success
        return t["task_id"]
    for _ in range(5):
        finish(member, "medium", tomorrow)  # 5 x (2 + 1 on time)
    for _ in range(3):
        finish(member, "urgent")            # 3 x 5
    for _ in range(2):
        finish(member, "low", yesterday)    # 2 x 1, late
    last = finish(admin, "high", yesterday)  # 3, late
    for d in range(5):
        r = member.post(f"{BASE}/orgs/{oid}/time-entries", json={"task_id": last, "minutes": 30,
                                                                 "date": (date.today() - timedelta(days=d)).isoformat()})
        assert r.is_success, r.text
    lb = owner.get(f"{BASE}/orgs/{oid}/leaderboard", params={"project_id": lb_prj}).json()
    rows = {r["user_id"]: r for r in lb["rows"]}
    me = rows[member.user_id]
    # 5 medium on time (10 + 5) + 3 urgent (15) + 2 low late (2) + 150 minutes (2 hours) = 34
    assert (me["points"], me["breakdown"], me["completed"], me["on_time_count"], me["with_due"]) == \
        (34, {"tasks": 27, "on_time": 5, "hours": 2}, 10, 5, 7), me
    assert sorted(me["badges"]) == ["consistent", "finisher", "high_priority"], me["badges"]  # 5 of 7 on time is under 90%
    assert rows[admin.user_id]["points"] == 3 and lb["rows"][0]["user_id"] == member.user_id and me["rank"] == 1
    assert guest.user_id not in rows and lb["rules"]["priority_points"]["urgent"] == 5
    assert guest.get(f"{BASE}/orgs/{oid}/leaderboard").status_code == 403
    old = owner.get(f"{BASE}/orgs/{oid}/leaderboard", params={"project_id": lb_prj, "start": "2020-01-01", "end": "2020-01-31"}).json()
    assert all(r["points"] == 0 for r in old["rows"]), old
    # A member counts only projects they belong to: admin's points in prj2 (not member's) stay hidden.
    other = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "Hidden", "key": "HID"}).json()["project_id"]
    t = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "secret", "project_id": other, "priority": "urgent", "assignee_ids": [admin.user_id]}).json()
    owner.patch(f"{BASE}/orgs/{oid}/tasks/{t['task_id']}", json={"status": "done"})
    seen = {r["user_id"]: r["points"] for r in member.get(f"{BASE}/orgs/{oid}/leaderboard").json()["rows"]}
    full = {r["user_id"]: r["points"] for r in owner.get(f"{BASE}/orgs/{oid}/leaderboard").json()["rows"]}
    assert full[admin.user_id] - seen[admin.user_id] >= 5, (full, seen)
    assert member.get(f"{BASE}/orgs/{oid}/leaderboard", params={"project_id": other}).status_code == 403

    # Test scenario workbook: staff only.
    r = admin.get(f"{BASE}/orgs/{oid}/docs/test-scenarios")
    assert r.status_code == 200 and r.content[:2] == b"PK" and "spreadsheetml" in r.headers["content-type"], r.status_code
    import io
    from openpyxl import load_workbook
    names = load_workbook(io.BytesIO(r.content)).sheetnames
    assert names[0] == "Ringkasan" and "Docs" in names, names
    assert guest.get(f"{BASE}/orgs/{oid}/docs/test-scenarios").status_code == 403

    # Workspace activity log: who changed what, kept after the task is deleted.
    logged = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Audit me", "project_id": prj}).json()
    admin.patch(f"{BASE}/orgs/{oid}/tasks/{logged['task_id']}", json={"priority": "high"})
    admin.delete(f"{BASE}/orgs/{oid}/tasks/{logged['task_id']}")
    log = owner.get(f"{BASE}/orgs/{oid}/activity", params={"project_id": prj, "limit": 3}).json()
    top = [(a["action"], a["user_id"], a["task_title"], a.get("task_exists")) for a in log["items"]]
    assert top[:3] == [("deleted", admin.user_id, "Audit me", False), ("updated", admin.user_id, "Audit me", False),
                       ("created", owner.user_id, "Audit me", False)], top
    assert log["next_before"] and owner.get(f"{BASE}/orgs/{oid}/activity", params={"before": log["next_before"]}).json()["items"]
    assert all(a["user_id"] == admin.user_id for a in owner.get(f"{BASE}/orgs/{oid}/activity", params={"user_id": admin.user_id}).json()["items"])
    assert member.get(f"{BASE}/orgs/{oid}/activity").status_code == 403
    assert guest.get(f"{BASE}/orgs/{oid}/activity").status_code == 403

    # Analytics: a task created and finished before the period still counts.
    assert owner.patch(f"{BASE}/orgs/{oid}/tasks/{task}", json={"status": "done"}).is_success
    start = (date.today() + timedelta(days=1)).isoformat()
    end = (date.today() + timedelta(days=5)).isoformat()
    a = owner.get(f"{BASE}/orgs/{oid}/analytics", params={"start": start, "end": end}).json()
    dash = owner.get(f"{BASE}/orgs/{oid}/analytics").json()
    assert a["total_tasks"] == dash["total_tasks"] >= 1, (a["total_tasks"], dash["total_tasks"])
    assert a["completed_tasks"] == dash["completed_tasks"] >= 1, (a["completed_tasks"], dash["completed_tasks"])

    # Members: password reset, resend invite and removal.
    mb = f"{BASE}/orgs/{oid}/members"
    known = httpx.post(f"{BASE}/auth/forgot-password", json={"email": member.email})
    unknown = httpx.post(f"{BASE}/auth/forgot-password", json={"email": f"nobody-{uuid.uuid4().hex[:6]}@example.com"})
    assert known.status_code == unknown.status_code == 200 and known.json() == unknown.json() == {"ok": True}
    assert httpx.get(f"{BASE}/auth/reset-password/bogus").status_code == 404
    assert httpx.post(f"{BASE}/auth/reset-password/bogus", json={"password": "newsecret1"}).status_code == 404
    assert admin.post(f"{mb}/{owner.user_id}/password-reset").status_code == 403
    assert member.post(f"{mb}/{owner.user_id}/password-reset").status_code == 403
    assert admin.post(f"{mb}/{member.user_id}/password-reset").is_success
    pending = f"t-pending-{uuid.uuid4().hex[:8]}@example.com"
    pend_id = owner.post(mb, json={"email": pending, "name": "P", "role": "member"}).json()["user_id"]
    assert admin.post(f"{mb}/{pend_id}/password-reset").status_code == 400  # not joined yet
    assert admin.post(f"{mb}/{pend_id}/resend-invite").is_success
    assert admin.post(f"{mb}/{member.user_id}/resend-invite").status_code == 400  # already joined
    assert admin.delete(f"{mb}/{owner.user_id}").status_code == 403
    assert owner.delete(f"{mb}/{owner.user_id}").status_code == 400  # not yourself
    assert admin.delete(f"{mb}/{pend_id}").is_success  # cancel invite
    rm_task = owner.post(f"{BASE}/orgs/{oid}/tasks", json={"title": "Leaver", "project_id": prj, "assignee_ids": [member.user_id, owner.user_id]}).json()
    assert member.user_id in rm_task["assignee_ids"]
    assert admin.delete(f"{mb}/{member.user_id}").is_success
    assert member.get(f"{BASE}/orgs/{oid}/projects").status_code == 403
    left = next(t for t in owner.get(f"{BASE}/orgs/{oid}/tasks").json() if t["task_id"] == rm_task["task_id"])
    assert member.user_id not in left["assignee_ids"] and left["assignee_id"] != member.user_id, left
    ids = {m["user_id"] for m in owner.get(mb).json()}
    assert member.user_id not in ids and pend_id not in ids
    acts = [a for a in owner.get(f"{BASE}/orgs/{oid}/activity").json()["items"] if a["action"] == "member_removed"]
    assert len(acts) == 2, acts
    owner.delete(f"{BASE}/orgs/{oid}/tasks/{rm_task['task_id']}")

    # Assigning gives access to the project; a plain member cannot give it, and nobody is told about a task they cannot open.
    boss, mem, out = user("boss"), user("mem"), user("outsider")
    for u, role in ((boss, "manager"), (mem, "member"), (out, "member")):
        assert owner.post(mb, json={"email": u.email, "name": role, "role": role}).is_success
    p2 = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "Access", "key": "ACC"}).json()["project_id"]
    for u in (boss, mem):
        assert owner.post(f"{BASE}/orgs/{oid}/projects/{p2}/members", json={"user_id": u.user_id}).is_success
    tasks = f"{BASE}/orgs/{oid}/tasks"
    seen = lambda u: {x["task_id"] for x in u.get(tasks).json()}
    noted = lambda u: len([n for n in owner_notes(u) if n["task_id"] == at])
    owner_notes = lambda u: (lambda d: d["items"] if isinstance(d, dict) else d)(u.get(f"{BASE}/orgs/{oid}/notifications").json())
    at = mem.post(tasks, json={"title": "Access", "project_id": p2}).json()["task_id"]
    r = mem.patch(f"{tasks}/{at}", json={"assignee_ids": [out.user_id]})
    assert r.status_code == 403 and "outsider" in r.json()["detail"], r.text
    assert mem.post(tasks, json={"title": "No", "project_id": p2, "assignee_ids": [out.user_id]}).status_code == 403
    assert mem.post(f"{tasks}/{at}/comments", json={"body": "x", "assignee_id": out.user_id}).status_code == 403
    assert mem.post(f"{tasks}/{at}/comments", json={"body": f"hi @{out.email}"}).is_success and noted(out) == 0
    assert boss.patch(f"{tasks}/{at}", json={"assignee_ids": [out.user_id]}).is_success
    assert at in seen(out) and noted(out) == 1
    assert mem.patch(f"{tasks}/{at}", json={"assignee_ids": [out.user_id, mem.user_id]}).is_success
    before = noted(out)
    assert owner.delete(f"{BASE}/orgs/{oid}/projects/{p2}/members/{out.user_id}").is_success
    assert mem.patch(f"{tasks}/{at}", json={"title": "Still editable"}).is_success and noted(out) == before and at not in seen(out)
    p3 = owner.post(f"{BASE}/orgs/{oid}/projects", json={"name": "Target", "key": "TGT"}).json()["project_id"]
    assert owner.patch(f"{tasks}/{at}", json={"project_id": p3}).is_success and at in seen(out)  # moving keeps assignees in
    print("ok: roles, guest access and analytics period")


if __name__ == "__main__":
    main()

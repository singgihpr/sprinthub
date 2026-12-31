"""Running timers: one per person, and Team Activity's numbers. Needs a real Mongo.

Run: cd backend && TEST_MONGO_URL=mongodb://localhost:27017 python -m pytest tests/test_timer.py
"""
import asyncio
from datetime import datetime, timedelta, timezone

from test_invite_smtp import server
from test_multi_project_superadmin import ORG, pytestmark, run  # noqa: F401


async def add_task(db, tid):
    await db.tasks.insert_one({"task_id": tid, "org_id": ORG, "project_id": "A", "title": tid, "status": "todo",
                               "assignee_ids": [], "logged_minutes": 0})


def test_simultaneous_starts_leave_one_timer(monkeypatch):
    async def scenario(db, call):
        for n in range(20):
            await add_task(db, f"t{n}")
            await asyncio.gather(*[call("ann", "POST", f"/orgs/{ORG}/timer/start", json={"task_id": f"t{n}"}) for _ in range(5)])
            assert await db.active_timers.count_documents({"user_id": "ann"}) == 1
        await call("ann", "POST", f"/orgs/{ORG}/timer/stop")
        assert await db.active_timers.count_documents({"user_id": "ann"}) == 0
    run(monkeypatch, scenario)


def test_stop_clears_old_duplicates(monkeypatch):
    async def scenario(db, call):
        await add_task(db, "t")
        at = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        await db.active_timers.insert_many([{"org_id": ORG, "user_id": "ann", "task_id": "t", "started_at": at} for _ in range(2)])
        await call("ann", "POST", f"/orgs/{ORG}/timer/stop")
        assert await db.active_timers.count_documents({}) == 0
        assert [e["minutes"] async for e in db.time_entries.find({})] == [5]
    run(monkeypatch, scenario)


def test_team_activity_today_follows_local_date(monkeypatch):
    async def scenario(db, call):
        await add_task(db, "t")
        # Between 00:00 and 07:00 in Jakarta, UTC is still on the day before.
        today = datetime.now(timezone.utc).date() + timedelta(days=1)
        monkeypatch.setattr(server, "local_today", lambda: today)
        await db.time_entries.insert_one({"org_id": ORG, "user_id": "ann", "task_id": "t", "minutes": 7,
                                          "date": today.isoformat(), "created_at": server.now_utc().isoformat()})
        data = await call("mgr", "GET", f"/orgs/{ORG}/team-activity")
        ann = next(m for m in data["members"] if m["user_id"] == "ann")
        assert ann["logged_today_minutes"] == 7
    run(monkeypatch, scenario)


def test_start_moves_a_todo_task_to_active(monkeypatch):
    async def scenario(db, call):
        async def start(**task):
            await db.tasks.update_one({"task_id": "t"}, {"$set": task})
            await asyncio.gather(*[call("ann", "POST", f"/orgs/{ORG}/timer/start", json={"task_id": "t"}) for _ in range(3)])
            return (await db.tasks.find_one({"task_id": "t"}))["status"]
        await add_task(db, "t")
        assert await start(status="new", status_category="todo") == "new"  # project A has no active status
        # The timer is still running here: starting it again also moves the task.
        assert await start(project_id="B", status="todo") == "in_progress"
        assert await db.task_activity.count_documents({"action": "updated", "field": "status"}) == 1
        assert await start(status="review", status_category="active") == "review"
        assert await start(status="done", status_category="done", completed_at="2026-01-01T00:00:00+00:00") == "in_progress"
        assert (await db.tasks.find_one({"task_id": "t"}))["completed_at"] is None
    run(monkeypatch, scenario)


def test_timesheet_shows_running_timers(monkeypatch):
    async def scenario(db, call):
        await add_task(db, "t")
        await db.tasks.insert_one({"task_id": "c", "org_id": ORG, "project_id": "C", "title": "c", "status": "todo", "assignee_ids": []})
        started = datetime.now(timezone.utc) - timedelta(minutes=5)
        for who, tid in (("ann", "t"), ("cy", "c")):
            await db.active_timers.insert_one({"org_id": ORG, "user_id": who, "task_id": tid, "started_at": started.isoformat()})
        day = started.astimezone(server.APP_TZ).date()
        base = f"/orgs/{ORG}/timesheet?start={day}&end={day}"

        async def seen(who, extra="&include_running=true"):
            return sorted((e["user_id"], e["minutes"], e.get("running", False)) for e in await call(who, "GET", base + extra))
        assert await seen("own") == [("ann", 5, True), ("cy", 5, True)]
        assert await seen("own", "") == []  # reports count saved time only
        assert await seen("mgr") == [("ann", 5, True)]  # no access to project C
        assert await seen("bob") == []  # members see only their own
        assert await seen("own", "&include_running=true&user_id=cy") == [("cy", 5, True)]
        past = day - timedelta(days=1)
        assert await call("own", "GET", f"/orgs/{ORG}/timesheet?start={past}&end={past}&include_running=true") == []
        await call("ann", "POST", f"/orgs/{ORG}/timer/stop")
        assert await seen("ann") == [("ann", 5, False)]
    run(monkeypatch, scenario)


def test_done_stops_the_timers_on_that_task_only(monkeypatch):
    async def scenario(db, call):
        async def timers(**on):
            await db.active_timers.delete_many({})
            at = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
            await db.active_timers.insert_many([{"org_id": ORG, "user_id": u, "task_id": t, "started_at": at} for u, t in on.items()])

        async def running():
            return sorted([t["user_id"] async for t in db.active_timers.find({})])
        for tid in ("t", "sub", "other"):
            await db.tasks.insert_one({"task_id": tid, "org_id": ORG, "project_id": "B", "title": tid, "status": "in_progress", "status_category": "active",
                                       "assignee_ids": [], "logged_minutes": 0, "parent_id": "t" if tid == "sub" else None})
        url = f"/orgs/{ORG}/tasks/t"

        await timers(ann="t", bob="t", mgr="sub", own="other")
        assert "timer_stopped" not in await call("ann", "PATCH", url, json={"status": "review"})
        assert await running() == ["ann", "bob", "mgr", "own"]
        r = await call("ann", "PATCH", url, json={"status": "done"})
        assert (r["timer_stopped"]["minutes"], r["logged_minutes"]) == (5, 10)
        assert await running() == ["mgr", "own"]
        told = [(n["user_id"], n["activity"]["minutes"], n["actor_id"]) async for n in db.notifications.find({"activity.action": "timer_stopped"})]
        assert told == [("bob", 5, "ann")]

        await timers(ann="other", bob="t")  # bulk edit, by someone timing one of the tasks
        r = await call("ann", "POST", f"/orgs/{ORG}/bulk/tasks", json={"task_ids": ["t", "other"], "status": "done"})
        assert (r["errors"], r["timer_stopped"]["task_id"], await running()) == ([], "other", [])

        await timers(ann="sub")  # GitHub/GitLab
        await server._set_status_by_integration(ORG, await db.tasks.find_one({"task_id": "sub"}, {"_id": 0}), "done", "octocat")
        assert await running() == []
        n = await db.notifications.find_one({"user_id": "ann", "activity.action": "timer_stopped"})
        assert n["activity"]["actor_name"] == "octocat"
    run(monkeypatch, scenario)


def test_done_asks_before_stopping_someone_elses_timer(monkeypatch):
    async def scenario(db, call):
        at = datetime.now(timezone.utc).isoformat()
        for tid, pid in (("t", "B"), ("c", "C")):
            await db.tasks.insert_one({"task_id": tid, "org_id": ORG, "project_id": pid, "title": tid, "status": "todo", "assignee_ids": [], "logged_minutes": 0})
        await db.active_timers.insert_many([{"org_id": ORG, "user_id": u, "task_id": t, "started_at": at} for u, t in (("ann", "t"), ("bob", "t"), ("cy", "c"))])
        url, bulk = f"/orgs/{ORG}/tasks/t?ask_timers=true", f"/orgs/{ORG}/bulk/tasks?ask_timers=true"

        async def unchanged():
            return (await db.tasks.find_one({"task_id": "t"}))["status"] == "todo" and await db.active_timers.count_documents({}) == 3
        r = await call("ann", "PATCH", url, 409, json={"status": "done"})
        assert r["detail"] == {"code": "timers_running", "msg": "Bob is still timing this task. Mark as done and stop that timer?"}
        r = await call("mgr", "PATCH", url, 409, json={"status": "done"})
        assert r["detail"]["msg"] == "Ann and Bob are still timing this task. Mark as done and stop those timers?"
        # Bulk: asks before changing anything, and never names people on tasks ann cannot open.
        r = await call("ann", "POST", bulk, 409, json={"task_ids": ["t", "c"], "status": "done"})
        assert "Bob is" in r["detail"]["msg"] and await unchanged()
        r = await call("ann", "POST", bulk, json={"task_ids": ["c"], "status": "done"})
        assert len(r["errors"]) == 1 and await unchanged()

        await call("ann", "PATCH", url, json={"status": "review"})  # not a done status
        await db.active_timers.delete_one({"user_id": "bob"})
        assert (await call("ann", "PATCH", url, json={"status": "done"}))["status"] == "done"  # only her own timer
    run(monkeypatch, scenario)


def test_long_timers(monkeypatch):
    async def scenario(db, call):
        base = f"/orgs/{ORG}/timer"
        await add_task(db, "t")

        async def timer(who, **ago):
            at = datetime.now(timezone.utc) - timedelta(**ago)
            await db.active_timers.delete_many({"user_id": who})
            await db.active_timers.insert_one({"org_id": ORG, "user_id": who, "task_id": "t", "started_at": at.isoformat()})
            return at

        async def row():
            rows = (await call("mgr", "GET", f"/orgs/{ORG}/team-activity"))["members"]
            t = next(m for m in rows if m["user_id"] == "ann")["active_timer"]
            return t["unconfirmed"], t["reminded"]

        # Stopped earlier: only the time up to then is saved.
        at = await timer("ann", hours=4)
        for bad in (at - timedelta(minutes=1), datetime.now(timezone.utc) + timedelta(minutes=5)):
            await call("ann", "POST", f"{base}/stop", 400, json={"stopped_at": bad.isoformat()})
        await call("ann", "POST", f"{base}/stop", 422, json={"stopped_at": "2026-01-01T10:00:00"})  # no time zone
        assert await db.active_timers.count_documents({}) == 1
        e = await call("ann", "POST", f"{base}/stop", json={"stopped_at": (at + timedelta(minutes=90)).isoformat()})
        assert (e["minutes"], e.get("needs_review")) == (90, None)
        await call("ann", "POST", f"{base}/stop", 404, json={"stopped_at": at.isoformat()})
        await call("ann", "POST", f"{base}/confirm", 404)

        # Reminders: leads only, past 2 hours, once an hour, not right after "still working".
        mails = []

        async def send_email(**mail):
            server._assert_safe_email(mail["subject"], mail["html"])
            mails.append(mail)
        monkeypatch.setattr(server, "send_email", send_email)
        monkeypatch.setattr(server, "APP_BASE_URL", "https://app.test")
        await db.tasks.update_one({"task_id": "t"}, {"$set": {"title": "<b>Fix</b>\nlogin"}})
        await call("mgr", "POST", f"{base}/ann/remind", 404)
        await timer("ann", hours=1)
        await call("mgr", "POST", f"{base}/ann/remind", 400)
        await timer("ann", hours=3)
        await call("bob", "POST", f"{base}/ann/remind", 403)
        assert await row() == (True, False)
        await call("mgr", "POST", f"{base}/ann/remind")
        assert await row() == (True, True)
        await call("own", "POST", f"{base}/ann/remind", 409)
        assert [n["actor_id"] async for n in db.notifications.find({"user_id": "ann"})] == ["mgr"]
        assert [(m["to"], m["subject"]) for m in mails] == [("ann@x.com", "Are you still working on <b>Fix</b> login?")]
        assert "&lt;b&gt;Fix" in mails[0]["html"] and "https://app.test/tasks/t" in mails[0]["html"]
        assert (await call("ann", "POST", f"{base}/confirm"))["confirmed_at"]
        assert (await row())[0] is False
        await call("own", "POST", f"{base}/ann/remind", 400)
        await timer("mgr", hours=3)
        await call("mgr", "POST", f"{base}/mgr/remind", 400)

        # The 6-hour limit, however late the check runs; a "still working" does not extend it.
        await db.tasks.update_one({"task_id": "t"}, {"$set": {"logged_minutes": 0}})
        await timer("ann", hours=60)
        await call("ann", "POST", f"{base}/confirm")
        await timer("bob", hours=5, minutes=59)
        await server._stop_overdue_timers()
        await server._stop_overdue_timers()
        assert sorted([t["user_id"] async for t in db.active_timers.find({})]) == ["bob", "mgr"]
        saved = [x async for x in db.time_entries.find({"needs_review": True})]
        assert [(x["user_id"], x["minutes"]) for x in saved] == [("ann", 360)]
        assert (await db.tasks.find_one({"task_id": "t"}))["logged_minutes"] == 360
        assert await db.notifications.count_documents({"user_id": "ann", "activity.action": "timer_auto_stopped"}) == 1
        # Saving the entry unchanged is the check.
        r = await call("ann", "PATCH", f"/orgs/{ORG}/time-entries/{saved[0]['entry_id']}", json={"minutes": 360})
        assert "needs_review" not in r and await db.time_entries.count_documents({"needs_review": True}) == 0
    run(monkeypatch, scenario)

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
        assert await start(status="done", status_category="done") == "done"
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

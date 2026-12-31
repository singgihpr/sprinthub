"""Workload capacity in Team Activity: work left this week. Needs a real Mongo.

Run: cd backend && TEST_MONGO_URL=mongodb://localhost:27017 python -m pytest tests/test_workload.py
"""
from datetime import date

from test_invite_smtp import server
from test_multi_project_superadmin import ORG, pytestmark, run  # noqa: F401


def test_work_left_this_week(monkeypatch):
    async def scenario(db, call):
        monkeypatch.setattr(server, "local_today", lambda: date(2026, 12, 30))  # Wednesday; Sunday is 3 January
        for i, (status, due, est, logged) in enumerate([
            ("in_progress", None, 10, 240),       # 6h left
            ("in_progress", "2027-02-01", 2, 0),  # being worked on: 2h
            ("todo", "2027-01-03", 4, 0),         # due Sunday: 4h
            ("todo", "2026-12-01", 1, 0),         # overdue: 1h
            ("review", None, 1, 600),             # over its estimate: 0h, not negative
            ("todo", "2026-12-31", None, 0),      # no estimate
            ("todo", "2027-01-04", 50, 0),        # next week
            ("todo", None, 50, 0),                # backlog
            ("done", "2026-12-30", 50, 0),
        ]):
            await db.tasks.insert_one({"task_id": f"t{i}", "org_id": ORG, "project_id": "B", "title": f"t{i}", "status": status, "due_date": due,
                                       "estimate_hours": est, "logged_minutes": logged, "assignee_ids": ["ann"]})
        members = {m["user_id"]: m for m in (await call("mgr", "GET", f"/orgs/{ORG}/team-activity"))["members"]}
        ann, bob = members["ann"], members["bob"]
        assert (ann["remaining_week_hours"], ann["week_task_count"], ann["unestimated_count"]) == (13, 6, 1)
        assert (bob["remaining_week_hours"], bob["week_task_count"], bob["unestimated_count"]) == (0, 0, 0)
    run(monkeypatch, scenario)

"""Reports count tasks on the team's calendar day (WIB), not the UTC one. Needs a real Mongo.

Run: cd backend && TEST_MONGO_URL=mongodb://localhost:27017 python -m pytest tests/test_local_dates.py
"""
from test_multi_project_superadmin import ORG, pytestmark, run  # noqa: F401


def test_early_morning_completion_counts_on_the_local_day(monkeypatch):
    async def scenario(db, call):
        # 01:00 WIB on 10 Dec is 18:00 UTC on 9 Dec.
        await db.tasks.insert_one({"task_id": "t", "org_id": ORG, "project_id": "B", "title": "t", "status": "done", "status_category": "done",
                                   "assignee_ids": ["ann"], "sprint_id": "s", "points": 3, "due_date": "2026-12-09",
                                   "created_at": "2026-12-01T00:00:00+00:00", "completed_at": "2026-12-09T18:00:00+00:00"})
        await db.sprints.insert_one({"sprint_id": "s", "org_id": ORG, "project_id": "B", "name": "S", "start_date": "2026-12-08", "end_date": "2026-12-11"})
        a = await call("own", "GET", f"/orgs/{ORG}/analytics?start=2026-12-09&end=2026-12-10")
        assert [d["completed"] for d in a["completed_series"]] == [0, 1]
        assert (await call("own", "GET", f"/orgs/{ORG}/analytics?start=2026-12-08&end=2026-12-09"))["completed_tasks"] == 0
        rows = (await call("own", "GET", f"/orgs/{ORG}/leaderboard?start=2026-12-10&end=2026-12-10"))["rows"]
        ann = next(r for r in rows if r["user_id"] == "ann")
        assert (ann["completed"], ann["on_time_count"]) == (1, 0)
        b = await call("own", "GET", f"/orgs/{ORG}/sprints/s/burndown?unit=points")
        assert [d["actual"] for d in b["series"]][:3] == [3, 3, 0]
    run(monkeypatch, scenario)

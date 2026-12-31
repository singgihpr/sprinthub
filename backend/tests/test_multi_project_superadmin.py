"""Tasks in more than one project, and the superadmin's user management. Needs a real Mongo.

Run: cd backend && TEST_MONGO_URL=mongodb://localhost:27017 python -m pytest tests/test_multi_project_superadmin.py
It works in its own temporary database and drops it afterwards.
"""
import asyncio
import os
import uuid

import httpx
import pytest
from fastapi import FastAPI
from motor.motor_asyncio import AsyncIOMotorClient

from test_invite_smtp import server

URL = os.environ.get("TEST_MONGO_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_MONGO_URL is not set")
ORG = "org_1"


def run(monkeypatch, scenario):
    async def main():
        client = AsyncIOMotorClient(URL)
        name = f"sprinthub_test_{uuid.uuid4().hex[:8]}"
        db = client[name]
        monkeypatch.setattr(server, "db", db)
        monkeypatch.setattr(server, "SUPERADMINS", {"root@x.com"})
        app = FastAPI()
        app.include_router(server.api)
        try:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://app.test") as hc:
                async def call(who, method, path, status=200, **kw):
                    headers = {"Authorization": f"Bearer {server.create_access_token(who, who)}"} if who else {}
                    r = await hc.request(method, f"/api{path}", headers=headers, **kw)
                    hc.cookies.clear()
                    assert r.status_code == status, (method, path, r.status_code, r.text)
                    return r.json()
                for uid, role in (("root", None), ("own", "owner"), ("mgr", "manager"), ("ann", "member"), ("bob", "member"), ("gus", "guest"), ("cy", "member")):
                    await db.users.insert_one({"user_id": uid, "email": f"{uid}@x.com", "name": uid.title(), "created_at": "2026-01-01",
                                               "password_hash": server.hash_password("secret1")})
                    if role:
                        await db.memberships.insert_one({"membership_id": uid, "org_id": ORG, "user_id": uid, "role": role})
                await db.organizations.insert_one({"org_id": ORG, "name": "Org", "owner_id": "own"})
                for pid in ("A", "B", "C"):
                    await db.projects.insert_one({"project_id": pid, "org_id": ORG, "key": pid, "name": f"Project {pid}"})
                await db.projects.update_one({"project_id": "A"}, {"$set": {"statuses": [
                    {"key": "new", "label": "New", "color": "#111111", "category": "todo"}, {"key": "shipped", "label": "Shipped", "color": "#222222", "category": "done"}]}})
                # ann is only in the main project A, bob and gus only in the extra one B, cy only in C.
                for pid, uid in (("A", "ann"), ("B", "ann"), ("B", "bob"), ("B", "gus"), ("C", "cy"), ("A", "mgr"), ("B", "mgr")):
                    await db.project_members.insert_one({"org_id": ORG, "project_id": pid, "user_id": uid})
                await scenario(db, call)
        finally:
            await client.drop_database(name)
            client.close()
    asyncio.run(main())


def test_task_in_two_projects(monkeypatch):
    async def scenario(db, call):
        o = f"/orgs/{ORG}"
        t = await call("ann", "POST", f"{o}/tasks", json={"title": "Shared", "project_id": "A", "extra_project_ids": ["B", "A", "B"], "assignee_ids": ["bob"]})
        assert t["extra_project_ids"] == ["B"] and t["status"] == "new"
        sub = await call("bob", "POST", f"{o}/tasks", json={"title": "Sub", "project_id": "A", "parent_id": t["task_id"]})
        assert sub["extra_project_ids"] == ["B"]
        path = f"{o}/tasks/{t['task_id']}"

        # Seen through the extra project, with what is needed to show the main one; hidden from others.
        seen = await call("bob", "GET", f"{o}/tasks")
        assert {x["title"] for x in seen} == {"Shared", "Sub"} and seen[0]["home_project"]["statuses"][0]["key"] == "new"
        assert "home_project" not in (await call("ann", "GET", f"{o}/tasks"))[0]
        assert await call("cy", "GET", f"{o}/tasks") == []
        await call("cy", "GET", f"{path}/comments", 403)

        # bob edits, gus only looks; neither leaves the main project without it.
        assert (await call("bob", "PATCH", path, json={"status": "shipped"}))["status_category"] == "done"
        await call("gus", "PATCH", path, 403, json={"title": "x"})
        await call("bob", "PATCH", path, 403, json={"project_id": "B"})
        await call("bob", "DELETE", path, 403)
        await call("bob", "PATCH", path, 403, json={"extra_project_ids": ["B", "C"]})
        await call("ann", "PATCH", f"{o}/tasks/{sub['task_id']}", 400, json={"extra_project_ids": []})
        await call("own", "PATCH", path, 404, json={"extra_project_ids": ["nope"]})

        # Counted in each project's report, and once in total.
        await call("bob", "POST", f"{o}/time-entries", json={"task_id": t["task_id"], "minutes": 30})
        for pid in ("A", "B"):
            r = await call("own", "GET", f"{o}/analytics?project_id={pid}")
            assert (r["total_tasks"], r["total_logged_minutes"]) == (2, 30)
        assert (await call("own", "GET", f"{o}/analytics"))["total_tasks"] == 2
        assert (await call("own", "GET", f"{o}/analytics?project_id=C"))["total_tasks"] == 0
        sheet = await call("bob", "GET", f"{o}/timesheet?start=2000-01-01&end=2000-12-31")
        assert sheet == []
        assert (await call("bob", "GET", f"{o}/time-entries"))[0]["minutes"] == 30
        assert any(a["action"] == "created" for a in (await call("mgr", "GET", f"{o}/activity?project_id=B"))["items"])

        # A project the user cannot see is kept when they save the ones they can.
        await call("own", "PATCH", path, json={"extra_project_ids": ["B", "C"]})
        assert set((await call("ann", "PATCH", path, json={"extra_project_ids": ["B"]}))["extra_project_ids"]) == {"B", "C"}
        assert set((await db.tasks.find_one({"task_id": sub["task_id"]}))["extra_project_ids"]) == {"B", "C"}
        await call("cy", "GET", f"{path}/comments")

        # Taking away the project an assignee relies on: refused for a member, a manager adds them.
        await call("ann", "PATCH", path, 403, json={"extra_project_ids": []})
        await call("mgr", "PATCH", path, json={"extra_project_ids": []})
        assert await db.project_members.find_one({"project_id": "A", "user_id": "bob"})

        # Moving to an extra project makes it the main one.
        await call("own", "PATCH", path, json={"extra_project_ids": ["B", "C"]})
        moved = await call("own", "PATCH", path, json={"project_id": "B"})
        assert (moved["project_id"], moved["extra_project_ids"], moved["status"]) == ("B", ["C"], "done")

        # Copies keep the projects.
        assert (await call("own", "POST", f"{path}/duplicate"))["extra_project_ids"] == ["C"]

        # Deleting the main project keeps shared tasks (and subtasks) in the other one.
        only_b = await call("own", "POST", f"{o}/tasks", json={"title": "Only B", "project_id": "B"})
        assert (await call("own", "DELETE", f"{o}/projects/B"))["deleted_tasks"] == 1
        left = {x["task_id"]: x async for x in db.tasks.find({})}
        assert only_b["task_id"] not in left and len(left) == 4
        assert all(x["project_id"] == "C" and x["extra_project_ids"] == [] for x in left.values())
    run(monkeypatch, scenario)


def test_tasks_made_before_extra_projects(monkeypatch):
    async def scenario(db, call):
        await db.tasks.insert_one({"task_id": "old", "org_id": ORG, "project_id": "A", "title": "Old", "status": "new", "created_at": "2026-01-01"})
        assert [t["task_id"] for t in await call("ann", "GET", f"/orgs/{ORG}/tasks")] == ["old"]
        await call("bob", "PATCH", f"/orgs/{ORG}/tasks/old", 403, json={"title": "x"})
        assert (await call("ann", "PATCH", f"/orgs/{ORG}/tasks/old", json={"title": "New", "project_id": "B"}))["project_id"] == "B"
    run(monkeypatch, scenario)


def test_superadmin(monkeypatch):
    async def scenario(db, call):
        await call("own", "GET", "/admin/users", 403)
        await call("own", "PATCH", "/admin/users/bob", 403, json={"disabled": True})
        data = await call("root", "GET", "/admin/users")
        assert len(data["users"]) == 7 and not any("password_hash" in u for u in data["users"])
        assert (await call("root", "GET", "/auth/me"))["is_superadmin"] and not (await call("own", "GET", "/auth/me"))["is_superadmin"]
        await call("root", "GET", f"/orgs/{ORG}/tasks", 403)  # sees accounts, not workspace content

        # Signing up with a superadmin's address is refused: it would not prove who owns it.
        monkeypatch.setattr(server, "SUPERADMINS", {"root@x.com", "boss@x.com"})
        await call(None, "POST", "/auth/register", 403, json={"email": "Boss@x.com", "password": "secret1", "name": "Fake"})

        await call("root", "PATCH", "/admin/users/bob", json={"disabled": True})
        await call("bob", "GET", "/auth/me", 401)
        await call(None, "POST", "/auth/login", 403, json={"email": "bob@x.com", "password": "secret1"})
        await call("root", "PATCH", "/admin/users/bob", json={"disabled": False})
        await call("bob", "GET", "/auth/me")
        await call("root", "PATCH", "/admin/users/root", 400, json={"disabled": True})
        await call("root", "POST", "/admin/users/root/orgs", 400, json={"org_id": ORG, "role": "owner"})

        await db.organizations.insert_one({"org_id": "org_2", "name": "Two"})
        await call("root", "POST", "/admin/users/bob/orgs", json={"org_id": "org_2", "role": "manager"})
        await call("root", "POST", "/admin/users/bob/orgs", 400, json={"org_id": "org_2"})
        await call("root", "POST", "/admin/users/bob/orgs", 404, json={"org_id": "nope"})
        assert {o["org_id"]: o["role"] for o in await call("bob", "GET", "/orgs")} == {ORG: "member", "org_2": "manager"}
        assert (await db.task_activity.find_one({"org_id": "org_2"}))["action"] == "member_added"
    run(monkeypatch, scenario)

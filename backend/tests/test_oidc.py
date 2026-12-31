"""Google sign-in (OIDC) checks. No network, no Mongo: the provider and db are faked.

Run: cd backend && python -m pytest tests/test_oidc.py
"""
import asyncio
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import jwt
import pytest
from fastapi import FastAPI

from test_invite_smtp import _DB, server

ISS = "https://accounts.google.com"


@pytest.fixture
def ctx(monkeypatch):
    db = _DB()
    monkeypatch.setattr(server, "db", db)
    monkeypatch.setattr(server, "APP_BASE_URL", "https://app.test")
    monkeypatch.setattr(server, "OIDC_ISSUER_URL", ISS)
    monkeypatch.setattr(server, "OIDC_CLIENT_ID", "cid")
    monkeypatch.setattr(server, "OIDC_CLIENT_SECRET", "sec")
    c = {"db": db, "claims": {}, "posted": None}
    real = httpx.AsyncClient

    def provider(req):
        if req.url.path.endswith("openid-configuration"):
            return httpx.Response(200, json={"issuer": ISS, "authorization_endpoint": f"{ISS}/auth", "token_endpoint": f"{ISS}/token"})
        c["posted"] = parse_qs(req.content.decode())
        return httpx.Response(200, json={"id_token": jwt.encode(c["claims"], "x" * 32, algorithm="HS256")})

    monkeypatch.setattr(server.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(provider)))
    app = FastAPI()
    app.include_router(server.api)

    async def sign_in(state=None, params=None, **claims):
        async with real(transport=httpx.ASGITransport(app=app), base_url="https://app.test") as hc:
            r = await hc.get("/api/auth/oidc/login")
            q = {k: v[0] for k, v in parse_qs(urlparse(r.headers["location"]).query).items()}
            c["claims"] = {"iss": ISS, "aud": "cid", "sub": "1", "nonce": q["nonce"], "email": "Jane@x.com", "email_verified": True,
                           "name": "Jane", "exp": server.now_utc() + timedelta(hours=1), **claims}
            r2 = await hc.get("/api/auth/oidc/callback", params=params or {"code": "abc", "state": state or q["state"]})
            return q, r2
    c["sign_in"] = lambda *a, **kw: asyncio.run(sign_in(*a, **kw))
    return c


def _rejected(ctx, r):
    assert r.headers["location"] == "https://app.test/login?error=google"
    assert "access_token" not in r.headers.get("set-cookie", "")
    assert ctx["db"].users.docs == []


def test_new_user_signs_in(ctx):
    q, r = ctx["sign_in"]()
    assert q["redirect_uri"] == "https://app.test/api/auth/oidc/callback" and q["client_id"] == "cid"
    assert ctx["posted"]["redirect_uri"] == [q["redirect_uri"]] and ctx["posted"]["code"] == ["abc"]
    assert r.headers["location"] == "https://app.test/dashboard" and "access_token=" in r.headers["set-cookie"]
    assert ctx["db"].users.docs[0]["email"] == "jane@x.com"
    assert ctx["db"].memberships.docs[0]["role"] == "owner"


def test_existing_user_is_reused(ctx):
    ctx["db"].users.docs.append({"user_id": "u_1", "email": "jane@x.com", "name": "J", "password_hash": "h"})
    _, r = ctx["sign_in"]()
    assert r.headers["location"].endswith("/dashboard")
    assert [u["user_id"] for u in ctx["db"].users.docs] == ["u_1"]


@pytest.mark.parametrize("bad", [
    {"state": "forged"}, {"nonce": "other"}, {"aud": "other"}, {"iss": "https://evil.test"},
    {"email_verified": False}, {"exp": 1},
])
def test_rejects(ctx, bad):
    _rejected(ctx, ctx["sign_in"](**bad)[1])


def test_cancelled_at_google(ctx):
    _rejected(ctx, ctx["sign_in"](params={"error": "access_denied"})[1])


def test_not_configured(ctx, monkeypatch):
    monkeypatch.setattr(server, "OIDC_CLIENT_ID", "")
    r = asyncio.run(server.oidc_login())
    assert r.headers["location"] == "https://app.test/login?error=google"


def test_disabled_account_cannot_sign_in(ctx):
    ctx["db"].users.docs.append({"user_id": "u1", "email": "jane@x.com", "disabled": True})
    _, r = ctx["sign_in"]()
    assert r.headers["location"] == "https://app.test/login?error=disabled"
    assert "access_token" not in r.headers.get("set-cookie", "")

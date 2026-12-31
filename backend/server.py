from dotenv import load_dotenv
from pathlib import Path
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import io
import os
import uuid
import logging
import asyncio
import hashlib
import json
import csv
import html as _html
import secrets
import hmac
import re as _re_mod
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
import smtplib
import bcrypt
import jwt
import httpx
from datetime import datetime, timezone, timedelta, date
from zoneinfo import ZoneInfo
import calendar as _calendar
from typing import List, Optional, Literal
from fastapi import FastAPI, APIRouter, HTTPException, Request, Response, Depends, UploadFile, File, Form, BackgroundTasks
from fastapi.responses import JSONResponse, FileResponse, RedirectResponse, Response
import test_scenarios
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, EmailStr
from PIL import Image
from io import BytesIO
from email.message import EmailMessage
from email.utils import make_msgid
import base64

# ----------------------
# Setup
# ----------------------
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

JWT_SECRET = os.environ['JWT_SECRET']
JWT_ALG = "HS256"

app = FastAPI(title="Sprint Hub API")
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sprinthub")

# ----------------------
# Helpers
# ----------------------
def new_id(prefix: str = "id") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"

# Calendar dates (recurring tasks) follow the team's clock, not UTC.
APP_TZ = ZoneInfo(os.environ.get("APP_TIMEZONE", "Asia/Jakarta"))

def local_today() -> date:
    return datetime.now(APP_TZ).date()

def local_day(ts: Optional[str]) -> str:
    """The team's calendar day of a stored UTC timestamp, as YYYY-MM-DD ("" when there is none)."""
    if not ts:
        return ""
    d = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).astimezone(APP_TZ).date().isoformat()

def now_utc() -> datetime:
    return datetime.now(timezone.utc)

def iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if isinstance(dt, str):
        return dt
    return dt.isoformat()

def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt()).decode()

def verify_password(p: str, h: str) -> bool:
    try:
        return bcrypt.checkpw(p.encode(), h.encode())
    except Exception:
        return False

def create_access_token(user_id: str, email: str) -> str:
    payload = {
        "sub": user_id, "email": email, "type": "access",
        "iat": now_utc(), "exp": now_utc() + timedelta(days=7)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)

async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
        user = await db.users.find_one({"user_id": payload["sub"]}, {"_id": 0, "password_hash": 0})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        # A password reset logs out every session started before it.
        changed = user.get("password_changed_at")
        if changed and payload.get("iat", 0) < int(datetime.fromisoformat(changed).timestamp()):  # iat is whole seconds
            raise HTTPException(status_code=401, detail="Session ended. Please log in again.")
        if user.get("disabled"):
            raise HTTPException(status_code=401, detail=ACCOUNT_DISABLED)
        user["is_superadmin"] = is_superadmin(user["email"])
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

# Superadmins see and manage every account (not workspace content): SUPERADMIN_EMAILS, comma separated, and
# ADMIN_EMAIL. The latter needs its own ADMIN_PASSWORD, because the built-in default is public.
DEFAULT_ADMIN_PASSWORD = "Admin@1234"
SUPERADMINS = {e.strip().lower() for e in os.environ.get("SUPERADMIN_EMAILS", "").split(",") if e.strip()}
if os.environ.get("ADMIN_EMAIL") and os.environ.get("ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD) != DEFAULT_ADMIN_PASSWORD:
    SUPERADMINS.add(os.environ["ADMIN_EMAIL"].strip().lower())
ACCOUNT_DISABLED = "This account is disabled. Contact your administrator."

def is_superadmin(email: str) -> bool:
    return email.lower() in SUPERADMINS

async def require_superadmin(user: dict = Depends(get_current_user)) -> dict:
    if not user["is_superadmin"]:
        raise HTTPException(status_code=403, detail="Superadmin only")
    return user

def set_auth_cookie(response: Response, token: str):
    response.set_cookie(
        key="access_token", value=token,
        httponly=True, secure=True, samesite="none",
        max_age=7 * 24 * 60 * 60, path="/"
    )

async def insert_and_get(coll, doc: dict) -> dict:
    """Insert a copy so the returned dict has no ObjectId `_id`."""
    await coll.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


# ----------------------
# Models
# ----------------------
class RegisterBody(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    email: EmailStr
    password: str
    name: str

class LoginBody(BaseModel):
    email: EmailStr
    password: str

class OrgCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str
    logo: Optional[str] = None

class OrgUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: Optional[str] = None
    logo: Optional[str] = None

class ProfileUpdate(BaseModel):
    name: Optional[str] = None
    picture: Optional[str] = None

class PasswordChange(BaseModel):
    current_password: Optional[str] = None
    new_password: str = Field(..., min_length=6, max_length=128)

# Org roles, most to least privileged. Guests (clients) can view and comment
# on the projects they are added to, but cannot change work.
OrgRole = Literal["owner", "admin", "manager", "member", "guest"]

class MemberInvite(BaseModel):
    email: EmailStr
    name: str
    role: OrgRole = "member"

class MemberRoleUpdate(BaseModel):
    role: OrgRole

class InviteAccept(BaseModel):
    password: str = Field(..., min_length=6, max_length=128)

class ProjectCreate(BaseModel):
    name: str
    key: str
    description: Optional[str] = ""
    color: Optional[str] = "#4F46E5"
    status: Optional[Literal["planning", "active", "on_hold", "archived"]] = "active"

class StatusDef(BaseModel):
    key: str = Field(..., pattern=r"^[a-z0-9_]{1,40}$")
    label: str = Field(..., min_length=1, max_length=40)
    color: str = Field("#94A3B8", pattern=r"^#[0-9A-Fa-f]{6}$")
    category: Literal["todo", "active", "done"]

class CustomFieldDef(BaseModel):
    id: str = Field(..., pattern=r"^[a-z0-9_]{1,40}$")
    name: str = Field(..., min_length=1, max_length=60)
    type: Literal["text", "number", "date", "select", "checkbox", "url"]
    options: List[str] = Field(default_factory=list, max_length=30)

class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    color: Optional[str] = None
    status: Optional[Literal["planning", "active", "on_hold", "archived"]] = None
    statuses: Optional[List[StatusDef]] = Field(None, min_length=2, max_length=20)
    custom_fields: Optional[List[CustomFieldDef]] = Field(None, max_length=30)

class ProjectMemberAdd(BaseModel):
    user_id: str
    role: Optional[str] = "member"  # member/lead

class SprintCreate(BaseModel):
    project_id: str
    name: str
    goal: Optional[str] = ""
    start_date: Optional[str] = None
    end_date: Optional[str] = None

class SprintUpdate(BaseModel):
    name: Optional[str] = None
    goal: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    status: Optional[Literal["planned", "active", "completed"]] = None

class TaskCreate(BaseModel):
    project_id: str  # the main project: gives the task its statuses, custom fields, sprints and number
    extra_project_ids: List[str] = Field([], max_length=20)  # other projects the task also shows in
    title: str
    description: Optional[str] = ""
    status: Optional[str] = None  # a key of the project's statuses; default: its first status
    priority: str = "medium"  # low/medium/high/urgent
    type: str = "task"  # task/routine/bug/story
    assignee_id: Optional[str] = None
    assignee_ids: Optional[List[str]] = None
    tags: Optional[List[str]] = None
    sprint_id: Optional[str] = None
    start_date: Optional[str] = None
    due_date: Optional[str] = None
    estimate_hours: Optional[float] = 0
    repeat: Optional[Literal["none", "daily", "weekly", "monthly"]] = "none"
    points: Optional[float] = Field(None, ge=0, le=1000)
    custom_values: Optional[dict] = None
    parent_id: Optional[str] = None  # set to create a subtask
    template_id: Optional[str] = None  # copy checklist, tags and subtasks from a template

class ChecklistItem(BaseModel):
    id: str = Field(..., min_length=1, max_length=40)
    text: str = Field(..., min_length=1, max_length=500)
    done: bool = False

class TaskUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None
    priority: Optional[str] = None
    type: Optional[str] = None
    assignee_id: Optional[str] = None
    assignee_ids: Optional[List[str]] = None
    watcher_ids: Optional[List[str]] = None
    tags: Optional[List[str]] = None
    project_id: Optional[str] = None
    extra_project_ids: Optional[List[str]] = Field(None, max_length=20)
    sprint_id: Optional[str] = None
    start_date: Optional[str] = None
    due_date: Optional[str] = None
    estimate_hours: Optional[float] = None
    checklist: Optional[List[ChecklistItem]] = Field(None, max_length=200)
    points: Optional[float] = Field(None, ge=0, le=1000)
    custom_values: Optional[dict] = None  # merged into the task's values, field by field

class TemplateCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    task_id: str
    name: str = Field(..., min_length=1, max_length=120)

class NotificationsRead(BaseModel):
    ids: Optional[List[str]] = None  # none = mark all as read

# Fields a client may clear by sending null.
TASK_NULLABLE = {"assignee_id", "sprint_id", "start_date", "due_date", "points"}

# Statuses a project gets until it defines its own.
DEFAULT_STATUSES = [
    {"key": "todo", "label": "To Do", "color": "#94A3B8", "category": "todo"},
    {"key": "in_progress", "label": "In Progress", "color": "#3B82F6", "category": "active"},
    {"key": "review", "label": "In Review", "color": "#F59E0B", "category": "active"},
    {"key": "done", "label": "Done", "color": "#10B981", "category": "done"},
]
_BUILTIN_CATEGORY = {s["key"]: s["category"] for s in DEFAULT_STATUSES}

def project_statuses(project: Optional[dict]) -> list:
    return (project or {}).get("statuses") or DEFAULT_STATUSES

def status_category(t: dict) -> str:
    """todo / active / done. Tasks saved before custom statuses carry no category."""
    return t.get("status_category") or _BUILTIN_CATEGORY.get(t.get("status"), "todo")

def is_done(t: dict) -> bool:
    return status_category(t) == "done"

def pick_status(project: Optional[dict], wanted: Optional[str] = None, category: Optional[str] = None) -> dict:
    """The project's status `wanted`; else its first status in `category`; else its first status."""
    sts = project_statuses(project)
    by_key = {x["key"]: x for x in sts}
    if wanted in by_key:
        return by_key[wanted]
    return next((x for x in sts if x["category"] == category), sts[0])

async def next_task_number(project_id: str) -> int:
    """The next number in the project's task sequence (WEB-1, WEB-2, ...)."""
    p = await db.projects.find_one_and_update({"project_id": project_id}, {"$inc": {"task_seq": 1}},
                                              projection={"_id": 0, "task_seq": 1}, return_document=ReturnDocument.AFTER)
    return p["task_seq"]

async def insert_task(doc: dict) -> dict:
    """Insert a new task with its project number. Every task is created through here."""
    doc["number"] = await next_task_number(doc["project_id"])
    await db.tasks.insert_one(dict(doc))
    return doc

async def backfill_task_numbers():
    """Number tasks created before task keys existed, oldest first, per project."""
    for pid in await db.tasks.distinct("project_id", {"number": {"$exists": False}}):
        seq = (await db.projects.find_one({"project_id": pid}, {"_id": 0, "task_seq": 1}) or {}).get("task_seq") or 0
        top = await db.tasks.find_one({"project_id": pid, "number": {"$exists": True}}, {"_id": 0, "number": 1}, sort=[("number", -1)])
        seq = max(seq, top["number"] if top else 0)
        async for t in db.tasks.find({"project_id": pid, "number": {"$exists": False}}, {"_id": 0, "task_id": 1}).sort("created_at", 1):
            seq += 1
            await db.tasks.update_one({"task_id": t["task_id"]}, {"$set": {"number": seq}})
        await db.projects.update_one({"project_id": pid}, {"$set": {"task_seq": seq}})

TASK_KEY_RE = _re_mod.compile(r"\b([A-Z][A-Z0-9]{0,9})-(\d{1,7})\b")

async def find_task_by_key(org_id: str, key: str) -> Optional[dict]:
    """A task by its key (WEB-12), also when it had that key before moving projects."""
    m = TASK_KEY_RE.fullmatch(key.strip().upper())
    if not m:
        return None
    project = await db.projects.find_one({"org_id": org_id, "key": {"$regex": f"^{m.group(1)}$", "$options": "i"}}, {"_id": 0, "project_id": 1})
    task = project and await db.tasks.find_one({"org_id": org_id, "project_id": project["project_id"], "number": int(m.group(2))}, {"_id": 0})
    return task or await db.tasks.find_one({"org_id": org_id, "former_keys": m.group(0)}, {"_id": 0})

def clean_custom_values(project: dict, values: dict) -> dict:
    """Check values against the project's custom fields; None clears a value."""
    fields = {f["id"]: f for f in (project or {}).get("custom_fields") or []}
    out = {}
    for fid, v in (values or {}).items():
        f = fields.get(fid)
        if not f:
            raise HTTPException(status_code=400, detail=f"Unknown custom field: {fid}")
        if v is None or v == "":
            out[fid] = None
            continue
        kind = f["type"]
        try:
            if kind == "number":
                v = float(v)
            elif kind == "checkbox":
                v = bool(v)
            elif kind == "date":
                v = date.fromisoformat(str(v)).isoformat()
            elif kind == "select":
                if v not in f.get("options", []):
                    raise ValueError
            else:  # text / url
                v = str(v)[:2000]
                if kind == "url" and not v.startswith(("http://", "https://")):
                    raise ValueError
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail=f"Invalid value for {f['name']}")
        out[fid] = v
    return out

DATE_RE = r"^\d{4}-\d{2}-\d{2}$"

class TimeEntryCreate(BaseModel):
    task_id: str
    minutes: int = Field(gt=0, le=24 * 60)
    note: Optional[str] = Field("", max_length=500)
    date: Optional[str] = Field(None, pattern=DATE_RE)

class TimeEntryUpdate(BaseModel):
    minutes: Optional[int] = Field(None, gt=0, le=24 * 60)
    note: Optional[str] = Field(None, max_length=500)
    date: Optional[str] = Field(None, pattern=DATE_RE)

class CommentCreate(BaseModel):
    body: str = Field(..., min_length=1, max_length=5000)
    parent_id: Optional[str] = None    # reply to this comment
    assignee_id: Optional[str] = None  # assigned comment: someone must act on it

class CommentUpdate(BaseModel):
    body: Optional[str] = Field(None, min_length=1, max_length=5000)
    resolved: Optional[bool] = None

class ReactionToggle(BaseModel):
    emoji: Literal["👍", "❤️", "😄", "🎉", "👀", "✅"]

class DependencyCreate(BaseModel):
    depends_on: str  # this task waits on that task

# ----------------------
# Auth endpoints
# ----------------------
@api.post("/auth/register")
async def register(body: RegisterBody, response: Response):
    email = body.email.lower()
    existing = await db.users.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    if is_superadmin(email):  # sign-up does not prove who owns the address; Google does
        raise HTTPException(status_code=403, detail="Use Continue with Google for this email")
    user_id = new_id("user")
    doc = {
        "user_id": user_id,
        "email": email,
        "name": body.name,
        "password_hash": hash_password(body.password),
        "picture": None,
        "created_at": now_utc().isoformat(),
    }
    await db.users.insert_one(doc)
    # Create default org for new user
    org_id = new_id("org")
    await db.organizations.insert_one({
        "org_id": org_id, "name": f"{body.name}'s Workspace",
        "owner_id": user_id, "logo": None, "created_at": now_utc().isoformat()
    })
    await db.memberships.insert_one({
        "membership_id": new_id("mem"), "org_id": org_id,
        "user_id": user_id, "role": "owner", "created_at": now_utc().isoformat()
    })
    token = create_access_token(user_id, email)
    set_auth_cookie(response, token)
    return {"user_id": user_id, "email": email, "name": body.name, "token": token}

@api.post("/auth/login")
async def login(body: LoginBody, response: Response):
    email = body.email.lower()
    user = await db.users.find_one({"email": email})
    if not user or not user.get("password_hash") or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if user.get("disabled"):
        raise HTTPException(status_code=403, detail=ACCOUNT_DISABLED)
    token = create_access_token(user["user_id"], email)
    set_auth_cookie(response, token)
    return {
        "user_id": user["user_id"], "email": email,
        "name": user.get("name"), "picture": user.get("picture"),
        "is_superadmin": is_superadmin(email), "token": token
    }

@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    return {"ok": True}

@api.get("/auth/me")
async def me(user: dict = Depends(get_current_user)):
    return user

@api.patch("/auth/me")
async def update_profile(body: ProfileUpdate, user: dict = Depends(get_current_user)):
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields to update")
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": updates})
    updated = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0, "password_hash": 0})
    return {**updated, "is_superadmin": user["is_superadmin"]}

@api.post("/auth/change-password")
async def change_password(body: PasswordChange, user: dict = Depends(get_current_user)):
    u = await db.users.find_one({"user_id": user["user_id"]})
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    # If user already has a password, verify current
    if u.get("password_hash"):
        if not body.current_password or not verify_password(body.current_password, u["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect")
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"password_hash": hash_password(body.new_password)}})
    return {"ok": True}

class ForgotPassword(BaseModel):
    email: EmailStr

RESET_TTL = timedelta(hours=1)

async def _start_reset(u: dict, requested_by: Optional[str], background: BackgroundTasks):
    """Email a one-time 1-hour reset link. At most one request per user per minute."""
    last = await db.password_resets.find_one({"user_id": u["user_id"]}, {"_id": 0}, sort=[("created_at", -1)])
    if last and now_utc() - datetime.fromisoformat(last["created_at"]) < timedelta(seconds=60):
        return
    token = secrets.token_urlsafe(32)
    await db.password_resets.delete_many({"user_id": u["user_id"]})
    await db.password_resets.insert_one({
        "reset_id": new_id("rst"), "token_hash": _hash_token(token), "user_id": u["user_id"],
        "requested_by": requested_by, "created_at": now_utc().isoformat(), "expires_at": now_utc() + RESET_TTL,
    })
    if not APP_BASE_URL.startswith("https://"):
        logger.error(f"APP_BASE_URL must be https:// to email reset links (got {APP_BASE_URL!r}); reset email skipped")
        return
    subject, html = _reset_email(name=u.get("name") or "", token=token)
    background.add_task(send_email, to=u["email"], subject=subject, html=html)

async def _find_reset(token: str) -> dict:
    r = await db.password_resets.find_one({"token_hash": _hash_token(token)}, {"_id": 0})
    if not r or r["expires_at"].replace(tzinfo=timezone.utc) < now_utc():
        raise HTTPException(status_code=404, detail="Invalid or expired link")
    return r

@api.post("/auth/forgot-password")
async def forgot_password(body: ForgotPassword, background: BackgroundTasks):
    """Always the same answer, so it never tells whether an email has an account."""
    u = await db.users.find_one({"email": body.email.lower()}, {"_id": 0})
    if u and not _is_invited(u):
        await _start_reset(u, None, background)
    return {"ok": True}

@api.get("/auth/reset-password/{token}")
async def get_password_reset(token: str):
    r = await _find_reset(token)
    u = await db.users.find_one({"user_id": r["user_id"]}, {"_id": 0, "email": 1})
    if not u:
        raise HTTPException(status_code=404, detail="Invalid or expired link")
    return {"email": u["email"]}

@api.post("/auth/reset-password/{token}")
async def reset_password(token: str, body: InviteAccept):
    r = await _find_reset(token)
    if (await db.password_resets.delete_one({"reset_id": r["reset_id"]})).deleted_count == 0:
        raise HTTPException(status_code=404, detail="Invalid or expired link")  # used concurrently: single use
    await db.users.update_one({"user_id": r["user_id"]}, {"$set": {
        "password_hash": hash_password(body.password), "password_changed_at": now_utc().isoformat()}})
    return {"ok": True}

# Google sign-in: OIDC authorization code flow. Setup: see DEPLOYMENT.md "Google sign-in".
OIDC_ISSUER_URL = os.environ.get("OIDC_ISSUER_URL", "").strip().rstrip("/") or "https://accounts.google.com"
OIDC_CLIENT_ID = os.environ.get("OIDC_CLIENT_ID", "").strip()
OIDC_CLIENT_SECRET = os.environ.get("OIDC_CLIENT_SECRET", "").strip()
OIDC_STATE_COOKIE = "oidc_state"

def _oidc_redirect_uri() -> str:
    return f"{APP_BASE_URL}/api/auth/oidc/callback"

def _oidc_failed(reason: str, error: str = "google") -> RedirectResponse:
    logger.warning(f"Google sign-in failed: {reason}")
    res = RedirectResponse(f"{APP_BASE_URL}/login?error={error}", status_code=302)
    res.delete_cookie(OIDC_STATE_COOKIE, path="/api/auth/oidc")
    return res

async def _oidc_config(hc: httpx.AsyncClient) -> dict:
    r = await hc.get(f"{OIDC_ISSUER_URL}/.well-known/openid-configuration")
    r.raise_for_status()
    return r.json()

def _oidc_claims(id_token: str, issuer: str, state: str) -> dict:
    """Checked claims of an ID token. The token comes straight from the token endpoint over TLS,
    so OIDC Core 3.1.3.7 allows skipping its signature; every other check stays on."""
    claims = jwt.decode(id_token, audience=OIDC_CLIENT_ID, issuer=issuer, leeway=60, options={
        "verify_signature": False, "verify_exp": True, "verify_aud": True, "verify_iss": True,
        "require": ["exp", "aud", "iss", "sub"]})
    if not hmac.compare_digest(str(claims.get("nonce", "")), _hash_token(state)):
        raise jwt.InvalidTokenError("nonce mismatch")
    if not claims.get("email") or claims.get("email_verified") is not True:
        raise jwt.InvalidTokenError("email missing or not verified")
    return claims

@api.get("/auth/oidc/login")
async def oidc_login():
    if not (OIDC_CLIENT_ID and OIDC_CLIENT_SECRET and APP_BASE_URL):
        return _oidc_failed("OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and APP_BASE_URL must be set")
    try:
        async with httpx.AsyncClient(timeout=15) as hc:
            conf = await _oidc_config(hc)
    except (httpx.HTTPError, ValueError) as e:
        return _oidc_failed(f"discovery: {e!r}")
    state = secrets.token_urlsafe(32)
    url = httpx.URL(conf["authorization_endpoint"], params={
        "client_id": OIDC_CLIENT_ID, "redirect_uri": _oidc_redirect_uri(), "response_type": "code",
        "scope": "openid email profile", "state": state, "nonce": _hash_token(state), "prompt": "select_account"})
    res = RedirectResponse(str(url), status_code=302)
    # Lax: the cookie must come back on Google's top-level redirect.
    res.set_cookie(OIDC_STATE_COOKIE, state, max_age=600, path="/api/auth/oidc", httponly=True,
                   secure=APP_BASE_URL.startswith("https://"), samesite="lax")
    return res

@api.get("/auth/oidc/callback")
async def oidc_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    expected = request.cookies.get(OIDC_STATE_COOKIE, "")
    if not expected or not hmac.compare_digest(expected.encode(), state.encode()):
        return _oidc_failed("state mismatch")
    if error or not code:
        return _oidc_failed(error or "no code")
    try:
        async with httpx.AsyncClient(timeout=15) as hc:
            conf = await _oidc_config(hc)
            r = await hc.post(conf["token_endpoint"], data={
                "grant_type": "authorization_code", "code": code, "redirect_uri": _oidc_redirect_uri(),
                "client_id": OIDC_CLIENT_ID, "client_secret": OIDC_CLIENT_SECRET})
        if r.status_code != 200:
            return _oidc_failed(f"token endpoint {r.status_code}: {r.text[:200]}")
        data = _oidc_claims(r.json()["id_token"], conf["issuer"], state)
    except (httpx.HTTPError, jwt.InvalidTokenError, KeyError, ValueError) as e:
        return _oidc_failed(repr(e))
    email = data["email"].lower()
    user = await db.users.find_one({"email": email})
    if user and user.get("disabled"):
        return _oidc_failed("account disabled", "disabled")
    if not user:
        user_id = new_id("user")
        user_doc = {
            "user_id": user_id, "email": email, "name": data.get("name", email),
            "picture": data.get("picture"), "password_hash": None,
            "auth_provider": "google",
            "created_at": now_utc().isoformat()
        }
        await db.users.insert_one(user_doc)
        # default org
        org_id = new_id("org")
        await db.organizations.insert_one({
            "org_id": org_id, "name": f"{data.get('name', 'My')}'s Workspace",
            "owner_id": user_id, "logo": None, "created_at": now_utc().isoformat()
        })
        await db.memberships.insert_one({
            "membership_id": new_id("mem"), "org_id": org_id,
            "user_id": user_id, "role": "owner", "created_at": now_utc().isoformat()
        })
    else:
        user_id = user["user_id"]
        await db.users.update_one({"user_id": user_id}, {"$set": {"picture": data.get("picture"), "name": data.get("name", user.get("name")), "auth_provider": "google"}})
    res = RedirectResponse(f"{APP_BASE_URL}/dashboard", status_code=302)
    set_auth_cookie(res, create_access_token(user_id, email))
    res.delete_cookie(OIDC_STATE_COOKIE, path="/api/auth/oidc")
    return res

# ----------------------
# Organizations
# ----------------------
@api.get("/orgs")
async def list_orgs(user: dict = Depends(get_current_user)):
    memberships = await db.memberships.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(500)
    org_ids = [m["org_id"] for m in memberships]
    orgs = await db.organizations.find({"org_id": {"$in": org_ids}}, {"_id": 0}).sort("created_at", 1).to_list(500)
    role_map = {m["org_id"]: m["role"] for m in memberships}
    for o in orgs:
        o["role"] = role_map.get(o["org_id"])
    return orgs

@api.post("/orgs")
async def create_org(body: OrgCreate, user: dict = Depends(get_current_user)):
    org_id = new_id("org")
    doc = {"org_id": org_id, "name": body.name, "owner_id": user["user_id"],
           "logo": body.logo, "created_at": now_utc().isoformat()}
    await db.organizations.insert_one(dict(doc))
    await db.memberships.insert_one({
        "membership_id": new_id("mem"), "org_id": org_id,
        "user_id": user["user_id"], "role": "owner", "created_at": now_utc().isoformat()
    })
    doc["role"] = "owner"
    doc.pop("_id", None)
    return doc

@api.patch("/orgs/{org_id}")
async def update_org(org_id: str, body: OrgUpdate, user: dict = Depends(get_current_user)):
    m = await db.memberships.find_one({"org_id": org_id, "user_id": user["user_id"]}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=403, detail="Not a member of this organization")
    if m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only owner or admin can edit workspace")
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields to update")
    result = await db.organizations.update_one({"org_id": org_id}, {"$set": updates})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Workspace not found")
    org = await db.organizations.find_one({"org_id": org_id}, {"_id": 0})
    org["role"] = m["role"]
    return org

MAX_LOGO_UPLOAD = 5 * 1024 * 1024  # 5 MB raw
LOGO_SIZE = 256  # target square px

def _resize_to_data_url(raw: bytes, size: int = LOGO_SIZE) -> str:
    """Open bytes as image, center-crop to square, resize to size×size, return webp data URL."""
    with Image.open(BytesIO(raw)) as im:
        im = im.convert("RGBA")
        w, h = im.size
        m = min(w, h)
        left = (w - m) // 2
        top = (h - m) // 2
        im = im.crop((left, top, left + m, top + m))
        im = im.resize((size, size), Image.LANCZOS)
        out = BytesIO()
        im.save(out, format="WEBP", quality=85, method=6)
        b64 = base64.b64encode(out.getvalue()).decode()
    return f"data:image/webp;base64,{b64}"

@api.post("/orgs/{org_id}/logo")
async def upload_org_logo(org_id: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    m = await db.memberships.find_one({"org_id": org_id, "user_id": user["user_id"]}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=403, detail="Not a member of this organization")
    if m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only owner or admin can upload workspace logo")
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(raw) > MAX_LOGO_UPLOAD:
        raise HTTPException(status_code=400, detail="Image too large (max 5 MB)")
    try:
        data_url = _resize_to_data_url(raw)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid image file")
    result = await db.organizations.update_one({"org_id": org_id}, {"$set": {"logo": data_url}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Workspace not found")
    org = await db.organizations.find_one({"org_id": org_id}, {"_id": 0})
    org["role"] = m["role"]
    return org



async def ensure_member(org_id: str, user_id: str) -> dict:
    m = await db.memberships.find_one({"org_id": org_id, "user_id": user_id}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=403, detail="Not a member of this organization")
    return m

async def require_not_guest(org_id: str, user: dict) -> dict:
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] == "guest":
        raise HTTPException(status_code=403, detail="Guests have read-only access")
    return m

# ----------------------
# Members
# ----------------------
@api.get("/orgs/{org_id}/members")
async def list_members(org_id: str, user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    members = await db.memberships.find({"org_id": org_id}, {"_id": 0}).to_list(500)
    user_ids = [m["user_id"] for m in members]
    users = await db.users.find({"user_id": {"$in": user_ids}}, {"_id": 0}).to_list(500)
    umap = {u["user_id"]: u for u in users}
    out = []
    for m in members:
        u = umap.get(m["user_id"], {})
        invited = not u.pop("password_hash", None) and u.get("auth_provider") != "google"
        out.append({**u, "role": m["role"], "membership_id": m["membership_id"], "invited": invited})
    return out

def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

@api.post("/orgs/{org_id}/members")
async def invite_member(org_id: str, body: MemberInvite, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    if body.role == "owner" and m["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only an owner can add another owner")
    email = body.email.lower()
    org = await db.organizations.find_one({"org_id": org_id}, {"_id": 0})
    org_name = (org or {}).get("name") or EMAIL_FROM_NAME
    existing = await db.users.find_one({"email": email})
    if existing:
        target_id = existing["user_id"]
        name = existing.get("name") or body.name
        needs_password = not existing.get("password_hash") and existing.get("auth_provider") != "google"
    else:
        target_id = new_id("user")
        name = body.name
        needs_password = True
        await db.users.insert_one({
            "user_id": target_id, "email": email, "name": body.name,
            "password_hash": None, "picture": None,
            "created_at": now_utc().isoformat()
        })
    already = await db.memberships.find_one({"org_id": org_id, "user_id": target_id})
    if already:
        raise HTTPException(status_code=400, detail="User already a member")
    await db.memberships.insert_one({
        "membership_id": new_id("mem"), "org_id": org_id,
        "user_id": target_id, "role": body.role, "created_at": now_utc().isoformat()
    })
    await _issue_invite(org_id, org_name, email, name, body.role, user, background, needs_password)
    return {"ok": True, "user_id": target_id, "invited": needs_password}

async def _issue_invite(org_id: str, org_name: str, email: str, name: str, role: str, inviter: dict,
                        background: BackgroundTasks, needs_password: bool = True):
    """Email an invite. A password-setup invite gets a new 7-day token that replaces the
    pending one for this org (other orgs keep theirs)."""
    token = None
    if needs_password:
        token = secrets.token_urlsafe(32)
        await db.invites.delete_many({"org_id": org_id, "email": email})
        await db.invites.insert_one({
            "invite_id": new_id("inv"), "token_hash": _hash_token(token),
            "org_id": org_id, "email": email, "name": name, "role": role,
            "invited_by": inviter["user_id"], "created_at": now_utc().isoformat(),
            "expires_at": now_utc() + timedelta(days=7),
        })
    if token and not APP_BASE_URL.startswith("https://"):
        logger.error(f"APP_BASE_URL must be https:// to email invite links (got {APP_BASE_URL!r}); invite email skipped")
    else:
        subject, html = _invite_email(name=name, inviter_name=inviter.get("name") or inviter.get("email") or "An admin",
                                      org_name=org_name, token=token)
        background.add_task(send_email, to=email, subject=subject, html=html)

def _is_invited(u: dict) -> bool:
    """Invited and never set a password (nor signs in with Google)."""
    return not u.get("password_hash") and u.get("auth_provider") != "google"

async def _member_target(org_id: str, user_id: str, actor: dict) -> tuple:
    """(actor membership, target membership, target user) for an Owner/Admin acting on a member.
    Admins cannot act on Owners."""
    m = await ensure_member(org_id, actor["user_id"])
    if m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    target = await db.memberships.find_one({"org_id": org_id, "user_id": user_id}, {"_id": 0})
    u = target and await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not target or not u:
        raise HTTPException(status_code=404, detail="Member not found")
    if target["role"] == "owner" and m["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only an owner can do this for an owner")
    return m, target, u

@api.post("/orgs/{org_id}/members/{user_id}/resend-invite")
async def resend_invite(org_id: str, user_id: str, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    _, target, u = await _member_target(org_id, user_id, user)
    if not _is_invited(u):
        raise HTTPException(status_code=400, detail="This member has already joined")
    org = await db.organizations.find_one({"org_id": org_id}, {"_id": 0})
    await _issue_invite(org_id, (org or {}).get("name") or EMAIL_FROM_NAME, u["email"], u.get("name") or "",
                        target["role"], user, background)
    return {"ok": True}

@api.post("/orgs/{org_id}/members/{user_id}/password-reset")
async def admin_password_reset(org_id: str, user_id: str, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    _, _, u = await _member_target(org_id, user_id, user)
    if _is_invited(u):
        raise HTTPException(status_code=400, detail="This member has not joined yet. Use Resend invite.")
    await _start_reset(u, user["user_id"], background)
    return {"ok": True}

@api.delete("/orgs/{org_id}/members/{user_id}")
async def remove_member(org_id: str, user_id: str, user: dict = Depends(get_current_user)):
    """Take someone out of the workspace: off its projects and tasks, timer saved. History stays."""
    if user_id == user["user_id"]:
        raise HTTPException(status_code=400, detail="You cannot remove yourself. Ask another owner or admin.")
    _, target, u = await _member_target(org_id, user_id, user)
    if target["role"] == "owner" and await db.memberships.count_documents({"org_id": org_id, "role": "owner"}) <= 1:
        raise HTTPException(status_code=400, detail="A workspace needs at least one owner")
    await _finish_timer(org_id, user_id)
    await db.project_members.delete_many({"org_id": org_id, "user_id": user_id})
    await db.tasks.update_many({"org_id": org_id, "assignee_id": user_id}, {"$set": {"assignee_id": None}})
    await db.tasks.update_many({"org_id": org_id, "$or": [{"assignee_ids": user_id}, {"watcher_ids": user_id}]},
                               {"$pull": {"assignee_ids": user_id, "watcher_ids": user_id}})
    await db.invites.delete_many({"org_id": org_id, "email": u["email"]})
    await db.memberships.delete_one({"org_id": org_id, "user_id": user_id})
    await db.task_activity.insert_one({
        "activity_id": new_id("act"), "org_id": org_id, "task_id": None, "project_id": None,
        "user_id": user["user_id"], "action": "member_removed", "text": u.get("name") or u["email"],
        "created_at": now_utc().isoformat(),
    })
    return {"ok": True}

@api.patch("/orgs/{org_id}/members/{user_id}")
async def update_member_role(org_id: str, user_id: str, body: MemberRoleUpdate, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    target = await db.memberships.find_one({"org_id": org_id, "user_id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Member not found")
    if m["role"] != "owner" and (target["role"] == "owner" or body.role == "owner"):
        raise HTTPException(status_code=403, detail="Only an owner can change owner roles")
    if target["role"] == "owner" and body.role != "owner":
        owners = await db.memberships.count_documents({"org_id": org_id, "role": "owner"})
        if owners <= 1:
            raise HTTPException(status_code=400, detail="A workspace needs at least one owner")
    await db.memberships.update_one({"org_id": org_id, "user_id": user_id}, {"$set": {"role": body.role}})
    return {"ok": True, "user_id": user_id, "role": body.role}

@api.get("/invites/{token}")
async def get_invite(token: str):
    inv = await db.invites.find_one({"token_hash": _hash_token(token)}, {"_id": 0, "token_hash": 0})
    if not inv or inv["expires_at"].replace(tzinfo=timezone.utc) < now_utc():
        raise HTTPException(status_code=404, detail="Invalid or expired invite")
    org = await db.organizations.find_one({"org_id": inv["org_id"]}, {"_id": 0})
    return {"email": inv["email"], "name": inv.get("name"),
            "org_name": (org or {}).get("name", ""), "role": inv.get("role", "member")}

@api.post("/invites/{token}/accept")
async def accept_invite(token: str, body: InviteAccept, response: Response):
    inv = await db.invites.find_one({"token_hash": _hash_token(token)}, {"_id": 0})
    if not inv or inv["expires_at"].replace(tzinfo=timezone.utc) < now_utc():
        raise HTTPException(status_code=404, detail="Invalid or expired invite")
    deleted = await db.invites.delete_one({"invite_id": inv["invite_id"]})
    if deleted.deleted_count == 0:  # already accepted concurrently — single use
        raise HTTPException(status_code=404, detail="Invalid or expired invite")
    await db.users.update_one({"email": inv["email"]}, {"$set": {"password_hash": hash_password(body.password)}})
    u = await db.users.find_one({"email": inv["email"]}, {"_id": 0, "password_hash": 0})
    if not u:
        raise HTTPException(status_code=404, detail="Invited account no longer exists")
    jwt_token = create_access_token(u["user_id"], u["email"])
    set_auth_cookie(response, jwt_token)
    return {"user_id": u["user_id"], "email": u["email"], "name": u.get("name"),
            "picture": u.get("picture"), "is_superadmin": is_superadmin(u["email"]), "token": jwt_token}

# ----------------------
# Superadmin: every account in the system
# ----------------------
class AdminUserUpdate(BaseModel):
    disabled: bool

class AdminOrgAdd(BaseModel):
    org_id: str
    role: OrgRole = "member"

@api.get("/admin/users")
async def admin_list_users(user: dict = Depends(require_superadmin)):
    """All accounts with their workspaces, newest first, and all workspaces to choose from."""
    # ponytail: everything in one reply; page it when accounts reach the thousands
    orgs = await db.organizations.find({}, {"_id": 0, "org_id": 1, "name": 1}).sort("name", 1).to_list(None)
    names = {o["org_id"]: o["name"] for o in orgs}
    joined = {}
    async for m in db.memberships.find({}, {"_id": 0, "user_id": 1, "org_id": 1, "role": 1}):
        if m["org_id"] in names:
            joined.setdefault(m["user_id"], []).append({"org_id": m["org_id"], "name": names[m["org_id"]], "role": m["role"]})
    users = await db.users.find({}, {"_id": 0}).sort("created_at", -1).to_list(None)
    return {"orgs": orgs, "users": [{
        **{k: u.get(k) for k in ("user_id", "email", "name", "picture", "created_at")},
        "sign_in": "google" if u.get("auth_provider") == "google" else "invited" if _is_invited(u) else "password",
        "disabled": bool(u.get("disabled")), "is_superadmin": is_superadmin(u["email"]),
        "orgs": joined.get(u["user_id"], []),
    } for u in users]}

async def _admin_target(user_id: str) -> dict:
    """The account a superadmin acts on. Superadmins are out of reach: they cannot lock each other out,
    nor add each other to workspaces to read their content."""
    u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password_hash": 0})
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    if is_superadmin(u["email"]):
        raise HTTPException(status_code=400, detail="Superadmin accounts cannot be changed here")
    return u

@api.patch("/admin/users/{user_id}")
async def admin_update_user(user_id: str, body: AdminUserUpdate, user: dict = Depends(require_superadmin)):
    """Disable an account (it is signed out at once and cannot sign in) or enable it again."""
    await _admin_target(user_id)
    await db.users.update_one({"user_id": user_id}, {"$set": {"disabled": body.disabled}})
    if body.disabled:
        async for t in db.active_timers.find({"user_id": user_id}, {"_id": 0, "org_id": 1}):
            await _finish_timer(t["org_id"], user_id)
    logger.info(f"Superadmin {user['user_id']} set disabled={body.disabled} on {user_id}")
    return {"ok": True}

@api.post("/admin/users/{user_id}/orgs")
async def admin_add_to_org(user_id: str, body: AdminOrgAdd, user: dict = Depends(require_superadmin)):
    u = await _admin_target(user_id)
    if not await db.organizations.find_one({"org_id": body.org_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Workspace not found")
    if await db.memberships.find_one({"org_id": body.org_id, "user_id": user_id}, {"_id": 1}):
        raise HTTPException(status_code=400, detail="User already a member")
    now = now_utc().isoformat()
    await db.memberships.insert_one({"membership_id": new_id("mem"), "org_id": body.org_id,
                                     "user_id": user_id, "role": body.role, "created_at": now})
    await db.task_activity.insert_one({  # so the workspace's own admins can see who did it
        "activity_id": new_id("act"), "org_id": body.org_id, "task_id": None, "project_id": None,
        "user_id": user["user_id"], "actor_name": user.get("name") or user["email"],
        "action": "member_added", "text": u.get("name") or u["email"], "created_at": now,
    })
    return {"ok": True}

# ----------------------
# Projects
# ----------------------
async def _get_accessible_project_ids(org_id: str, user_id: str, role: str) -> Optional[List[str]]:
    """Return None if user can access ALL projects (owner/admin); otherwise the list of project_ids they belong to."""
    if role in ("owner", "admin"):
        return None
    pm = await db.project_members.find({"org_id": org_id, "user_id": user_id}, {"_id": 0}).to_list(500)
    return [p["project_id"] for p in pm]

async def require_project_access(org_id: str, project_id: str, user: dict) -> dict:
    """Ensure user is org member AND can access the given project. Returns membership."""
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin"):
        pm = await db.project_members.find_one({"org_id": org_id, "project_id": project_id, "user_id": user["user_id"]})
        if not pm:
            raise HTTPException(status_code=403, detail="No access to this project")
    return m

async def require_task_access(org_id: str, task_id: str, user: dict) -> dict:
    """Fetch task and check project access. Returns the task doc."""
    task = await db.tasks.find_one({"task_id": task_id, "org_id": org_id}, {"_id": 0})
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    if allowed is not None and not set(allowed) & set(task_projects(task)):
        raise HTTPException(status_code=403, detail="No access to this project")
    return task

def task_projects(t: dict) -> list:
    """The task's main project, then the others it shows in. Access to any of them opens the task."""
    return [t["project_id"], *(t.get("extra_project_ids") or [])]

def in_projects(ids: list) -> dict:
    """Mongo filter: tasks (or their activity) that show in any of these projects."""
    return {"$or": [{"project_id": {"$in": ids}}, {"extra_project_ids": {"$in": ids}}]}

def visible_project(t: dict, allowed: Optional[list]) -> str:
    """The project to name next to a task: its main one, unless the user can only open another."""
    return next((p for p in task_projects(t) if allowed is None or p in allowed), t["project_id"])

async def require_main_project(org_id: str, task: dict, user: dict):
    """Moving or deleting a task takes it from its main project, so an extra project is not enough."""
    try:
        await require_project_access(org_id, task["project_id"], user)
    except HTTPException:
        raise HTTPException(status_code=403, detail="Only people in the task's main project can move or delete it")

async def clean_extra_projects(org_id: str, wanted: list, user: dict, current: list = ()) -> list:
    """Extra projects chosen by the user. Ones already set that the user cannot see are kept."""
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    hidden = [p for p in current if allowed is not None and p not in allowed]
    wanted = [p for p in dict.fromkeys(wanted) if p not in hidden]
    if allowed is not None and set(wanted) - set(allowed):
        raise HTTPException(status_code=403, detail="No access to this project")
    if await db.projects.count_documents({"org_id": org_id, "project_id": {"$in": wanted}}) != len(wanted):
        raise HTTPException(status_code=404, detail="Project not found")
    return wanted + hidden

@api.get("/orgs/{org_id}/projects")
async def list_projects(org_id: str, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    q = {"org_id": org_id}
    if allowed is not None:
        q["project_id"] = {"$in": allowed}
    return await db.projects.find(q, {"_id": 0}).to_list(500)

@api.post("/orgs/{org_id}/projects")
async def create_project(org_id: str, body: ProjectCreate, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    doc = {
        "project_id": new_id("prj"), "org_id": org_id,
        "name": body.name, "key": body.key.upper(),
        "description": body.description, "color": body.color,
        "status": body.status or "active",
        "created_by": user["user_id"], "created_at": now_utc().isoformat()
    }
    await db.projects.insert_one(dict(doc))
    # creator becomes a project member (as lead)
    await db.project_members.insert_one({
        "org_id": org_id, "project_id": doc["project_id"], "user_id": user["user_id"],
        "role": "lead", "added_at": now_utc().isoformat(), "added_by": user["user_id"]
    })
    doc.pop("_id", None)
    return doc

@api.patch("/orgs/{org_id}/projects/{project_id}")
async def update_project(org_id: str, project_id: str, body: ProjectUpdate, user: dict = Depends(get_current_user)):
    m = await require_project_access(org_id, project_id, user)
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(status_code=400, detail="No fields to update")
    project = await db.projects.find_one({"project_id": project_id, "org_id": org_id}, {"_id": 0})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if "statuses" in updates:
        new = updates["statuses"]
        if len({x["key"] for x in new}) != len(new):
            raise HTTPException(status_code=400, detail="Each status needs its own key")
        cats = {x["category"] for x in new}
        if "done" not in cats or cats == {"done"}:
            raise HTTPException(status_code=400, detail="Keep at least one Done status and one that is not Done")
    if "custom_fields" in updates and len({f["id"] for f in updates["custom_fields"]}) != len(updates["custom_fields"]):
        raise HTTPException(status_code=400, detail="Each custom field needs its own id")
    await db.projects.update_one({"project_id": project_id, "org_id": org_id}, {"$set": updates})
    if "statuses" in updates:
        # Tasks in a removed status move to the first status of the same category;
        # every task's category follows its status.
        new_keys = {x["key"] for x in updates["statuses"]}
        for st in project_statuses(project):
            if st["key"] not in new_keys:
                to = pick_status({"statuses": updates["statuses"]}, None, st["category"])
                await db.tasks.update_many({"org_id": org_id, "project_id": project_id, "status": st["key"]},
                                           {"$set": {"status": to["key"]}})
        for st in updates["statuses"]:
            await db.tasks.update_many({"org_id": org_id, "project_id": project_id, "status": st["key"]},
                                       {"$set": {"status_category": st["category"]}})
    if "custom_fields" in updates:
        removed = {f["id"] for f in project.get("custom_fields") or []} - {f["id"] for f in updates["custom_fields"]}
        if removed:
            await db.tasks.update_many({"org_id": org_id, "project_id": project_id},
                                       {"$unset": {f"custom_values.{fid}": "" for fid in removed}})
    return await db.projects.find_one({"project_id": project_id}, {"_id": 0})

@api.delete("/orgs/{org_id}/projects/{project_id}")
async def delete_project(org_id: str, project_id: str, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only owner or admin can delete projects")
    project = await db.projects.find_one({"project_id": project_id, "org_id": org_id}, {"_id": 0})
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    # Tasks that also show in another project move there instead of being deleted.
    shared = await db.tasks.find({"org_id": org_id, "project_id": project_id, "parent_id": None, "extra_project_ids.0": {"$exists": True}}, {"_id": 0}).to_list(None)
    for t in shared:
        await update_task(org_id, t["task_id"], TaskUpdate(project_id=t["extra_project_ids"][0]), user)
    for coll in (db.tasks, db.recurring_tasks):
        await coll.update_many({"org_id": org_id, "extra_project_ids": project_id}, {"$pull": {"extra_project_ids": project_id}})
    # Cascade: collect task ids, then delete children
    task_ids = [t["task_id"] async for t in db.tasks.find({"org_id": org_id, "project_id": project_id}, {"_id": 0, "task_id": 1})]
    await db.tasks.delete_many({"org_id": org_id, "project_id": project_id})
    await db.sprints.delete_many({"org_id": org_id, "project_id": project_id})
    await db.project_members.delete_many({"org_id": org_id, "project_id": project_id})
    if task_ids:
        await db.time_entries.delete_many({"org_id": org_id, "task_id": {"$in": task_ids}})
        await db.comments.delete_many({"org_id": org_id, "task_id": {"$in": task_ids}})
        await db.active_timers.delete_many({"org_id": org_id, "task_id": {"$in": task_ids}})
        await delete_attachments(org_id, task_ids)
    doc_ids = [d["doc_id"] async for d in db.docs.find({"org_id": org_id, "project_id": project_id}, {"_id": 0, "doc_id": 1})]
    if doc_ids:
        await db.docs.delete_many({"doc_id": {"$in": doc_ids}})
        await db.doc_revisions.delete_many({"doc_id": {"$in": doc_ids}})
        await delete_attachments(org_id, doc_ids, "doc_id")
    await db.projects.delete_one({"project_id": project_id, "org_id": org_id})
    await db.task_activity.insert_one({
        "activity_id": new_id("act"), "org_id": org_id, "task_id": None, "project_id": project_id,
        "project_name": project.get("name"), "user_id": user["user_id"], "action": "project_deleted",
        "count": len(task_ids), "created_at": now_utc().isoformat(),
    })
    return {"ok": True, "deleted_tasks": len(task_ids)}

@api.get("/orgs/{org_id}/projects/{project_id}/members")
async def list_project_members(org_id: str, project_id: str, user: dict = Depends(get_current_user)):
    await require_project_access(org_id, project_id, user)
    members = await db.project_members.find({"org_id": org_id, "project_id": project_id}, {"_id": 0}).to_list(500)
    user_ids = [m["user_id"] for m in members]
    users = await db.users.find({"user_id": {"$in": user_ids}}, {"_id": 0, "password_hash": 0}).to_list(500)
    umap = {u["user_id"]: u for u in users}
    out = []
    for m in members:
        u = umap.get(m["user_id"], {})
        out.append({**u, "project_role": m.get("role", "member"), "added_at": m.get("added_at")})
    return out

@api.post("/orgs/{org_id}/projects/{project_id}/members")
async def add_project_member(org_id: str, project_id: str, body: ProjectMemberAdd, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    # user must be an org member
    target = await db.memberships.find_one({"org_id": org_id, "user_id": body.user_id})
    if not target:
        raise HTTPException(status_code=400, detail="User is not a member of the organization")
    existing = await db.project_members.find_one({"org_id": org_id, "project_id": project_id, "user_id": body.user_id})
    if existing:
        raise HTTPException(status_code=400, detail="Already a project member")
    doc = {
        "org_id": org_id, "project_id": project_id, "user_id": body.user_id,
        "role": body.role or "member", "added_at": now_utc().isoformat(),
        "added_by": user["user_id"]
    }
    await db.project_members.insert_one(dict(doc))
    return {"ok": True}

@api.delete("/orgs/{org_id}/projects/{project_id}/members/{user_id}")
async def remove_project_member(org_id: str, project_id: str, user_id: str, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    await db.project_members.delete_one({"org_id": org_id, "project_id": project_id, "user_id": user_id})
    return {"ok": True}

# ----------------------
# Sprints
# ----------------------
@api.get("/orgs/{org_id}/sprints")
async def list_sprints(org_id: str, user: dict = Depends(get_current_user),
                       project_id: Optional[str] = None, status: Optional[str] = None):
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    q = {"org_id": org_id}
    if allowed is not None:
        q["project_id"] = {"$in": allowed}
    if project_id:
        # further narrow, still respecting ACL
        if allowed is not None and project_id not in allowed:
            return []
        q["project_id"] = project_id
    if status:
        q["status"] = status
    return await db.sprints.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)

@api.post("/orgs/{org_id}/sprints")
async def create_sprint(org_id: str, body: SprintCreate, user: dict = Depends(get_current_user)):
    m = await require_project_access(org_id, body.project_id, user)
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    doc = {
        "sprint_id": new_id("spr"), "org_id": org_id, "project_id": body.project_id,
        "name": body.name, "goal": body.goal,
        "start_date": body.start_date, "end_date": body.end_date,
        "status": "planned", "created_at": now_utc().isoformat()
    }
    await db.sprints.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc

@api.patch("/orgs/{org_id}/sprints/{sprint_id}")
async def update_sprint(org_id: str, sprint_id: str, body: SprintUpdate, user: dict = Depends(get_current_user)):
    sprint = await db.sprints.find_one({"sprint_id": sprint_id, "org_id": org_id})
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    m = await require_project_access(org_id, sprint["project_id"], user)
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields to update")
    await db.sprints.update_one({"sprint_id": sprint_id, "org_id": org_id}, {"$set": updates})
    updated = await db.sprints.find_one({"sprint_id": sprint_id, "org_id": org_id}, {"_id": 0})
    return updated

@api.delete("/orgs/{org_id}/sprints/{sprint_id}")
async def delete_sprint(org_id: str, sprint_id: str, user: dict = Depends(get_current_user)):
    sprint = await db.sprints.find_one({"sprint_id": sprint_id, "org_id": org_id})
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    m = await require_project_access(org_id, sprint["project_id"], user)
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    await db.tasks.update_many(
        {"org_id": org_id, "sprint_id": sprint_id},
        {"$set": {"sprint_id": None, "former_sprint_name": sprint["name"]}}
    )
    await db.sprints.delete_one({"sprint_id": sprint_id, "org_id": org_id})
    return {"ok": True}

# ----------------------
# Tasks
# ----------------------
# Fields whose changes are written to the task activity log.
ACTIVITY_FIELDS = ["title", "description", "status", "priority", "type", "assignee_ids", "tags",
                   "project_id", "extra_project_ids", "sprint_id", "start_date", "due_date", "estimate_hours", "points"]

def task_assignees(t: dict) -> list:
    """Assignees of a task; tasks made before multi-assignee only have assignee_id."""
    if t.get("assignee_ids") is not None:
        return t["assignee_ids"]
    return [t["assignee_id"]] if t.get("assignee_id") else []

def clean_tags(tags: list) -> list:
    out = []
    for tag in tags or []:
        tag = " ".join(str(tag).split())[:30].lower()
        if tag and tag not in out:
            out.append(tag)
    return out[:20]

async def org_member_ids(org_id: str) -> set:
    ms = await db.memberships.find({"org_id": org_id}, {"_id": 0, "user_id": 1}).to_list(1000)
    return {m["user_id"] for m in ms}

async def clean_people(org_id: str, ids: list) -> list:
    """Keep only workspace members, without duplicates, in the given order."""
    members = await org_member_ids(org_id)
    return list(dict.fromkeys(i for i in ids or [] if i in members))

async def project_people(org_id: str, project_ids: list) -> set:
    """Everyone who can open any of the projects: their members, and the workspace's owners and admins."""
    ms = await db.memberships.find({"org_id": org_id}, {"_id": 0, "user_id": 1, "role": 1}).to_list(1000)
    pm = await db.project_members.find({"org_id": org_id, "project_id": {"$in": project_ids}}, {"_id": 0, "user_id": 1}).to_list(5000)
    in_project = {p["user_id"] for p in pm}
    return {m["user_id"] for m in ms if m["role"] in ("owner", "admin") or m["user_id"] in in_project}

async def ensure_can_open(org_id: str, project_ids: list, ids: list, user: dict):
    """People given work must be able to open one of the task's projects. Whoever may manage project members
    (manager and up) adds them by assigning, to the first project they can open; anyone else is refused."""
    can_open = await project_people(org_id, project_ids)
    missing = [i for i in dict.fromkeys(ids) if i not in can_open]
    if not missing:
        return
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        found = await db.users.find({"user_id": {"$in": missing}}, {"_id": 0, "name": 1, "email": 1}).to_list(100)
        names = ", ".join(u.get("name") or u["email"] for u in found)
        raise HTTPException(status_code=403, detail=f"Not in this project: {names}. Ask a manager to add them first.")
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    project_id = visible_project({"project_id": project_ids[0], "extra_project_ids": project_ids[1:]}, allowed)
    for uid in missing:
        await db.project_members.update_one(
            {"org_id": org_id, "project_id": project_id, "user_id": uid},
            {"$setOnInsert": {"role": "member", "added_at": now_utc().isoformat(), "added_by": user["user_id"]}}, upsert=True)

async def notify(org_id: str, task: dict, actor_id: str, activity: dict, extra: tuple = ()):
    """In-app notification for the task's watchers and assignees (never the actor),
    except people who cannot open any of the task's projects."""
    recipients = (set(task.get("watcher_ids") or []) | set(task_assignees(task)) | set(extra)) - {actor_id}
    if recipients:
        recipients &= await project_people(org_id, task_projects(task))
    if not recipients:
        return
    now = now_utc().isoformat()
    await db.notifications.insert_many([{
        "notification_id": new_id("ntf"), "org_id": org_id, "user_id": uid,
        "actor_id": actor_id, "task_id": task["task_id"], "task_title": task.get("title"),
        "activity": activity, "kind": notification_kind(task, activity, uid), "read": False, "created_at": now,
    } for uid in recipients])

def notification_kind(task: dict, activity: dict, uid: str) -> str:
    """Inbox tab of a notification: mention, assigned, deadline or update."""
    action = activity.get("action")
    if action in ("due_soon", "overdue"):
        return "deadline"
    if uid in (activity.get("mentions") or []):
        return "mention"
    if action == "comment_assigned" or (action == "created" and uid in task_assignees(task)):
        return "assigned"
    if activity.get("field") == "assignee_ids" and uid in (activity.get("new") or []) and uid not in (activity.get("old") or []):
        return "assigned"
    return "update"

async def log_activity(org_id: str, task: dict, user_id: str, action: str, quiet: bool = False, **extra):
    """Record a task event and tell the people following the task (unless quiet)."""
    await db.task_activity.insert_one({
        "activity_id": new_id("act"), "org_id": org_id, "task_id": task["task_id"],
        # Kept so the workspace log can filter by project and name the task after it is deleted.
        "project_id": task.get("project_id"), "extra_project_ids": task.get("extra_project_ids") or [], "task_title": task.get("title"),
        "user_id": user_id, "action": action, "created_at": now_utc().isoformat(), **extra,
    })
    if not quiet:
        await notify(org_id, task, user_id, {"action": action, **extra})

def checklist_changes(old: list, new: list) -> list:
    """Describe checklist edits as (action, text) pairs."""
    old_by_id = {i["id"]: i for i in old or []}
    new_ids = {i["id"] for i in new}
    out = [("checklist_removed", i["text"]) for i in old or [] if i["id"] not in new_ids]
    for i in new:
        before = old_by_id.get(i["id"])
        if before is None:
            out.append(("checklist_added", i["text"]))
        elif before.get("done") != i["done"]:
            out.append(("checklist_checked" if i["done"] else "checklist_unchecked", i["text"]))
    return out

@api.get("/orgs/{org_id}/tasks")
async def list_tasks(org_id: str, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    q = {"org_id": org_id}
    if allowed is not None:
        q |= in_projects(allowed)
    tasks = await db.tasks.find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)
    # Someone who only has an extra project still needs the main one's name, key, statuses and fields.
    away = {t["project_id"] for t in tasks} - set(allowed) if allowed is not None else set()
    if away:
        home = {p["project_id"]: p async for p in db.projects.find({"org_id": org_id, "project_id": {"$in": list(away)}},
                {"_id": 0, "project_id": 1, "name": 1, "key": 1, "color": 1, "statuses": 1, "custom_fields": 1})}
        for t in tasks:
            if t["project_id"] in home:
                t["home_project"] = home[t["project_id"]]
    return tasks

@api.post("/orgs/{org_id}/tasks")
async def create_task(org_id: str, body: TaskCreate, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    if body.parent_id:  # a subtask is in its parent's projects
        parent = await require_task_access(org_id, body.parent_id, user)
        if parent.get("parent_id"):
            raise HTTPException(status_code=400, detail="Subtasks cannot have subtasks")
        if parent["project_id"] != body.project_id:
            raise HTTPException(status_code=400, detail="A subtask must be in its parent's project")
        body.repeat = "none"
        extras = parent.get("extra_project_ids") or []
    else:
        await require_project_access(org_id, body.project_id, user)
        extras = [p for p in await clean_extra_projects(org_id, body.extra_project_ids, user) if p != body.project_id]
    tpl = None
    if body.template_id:
        tpl = await db.task_templates.find_one({"template_id": body.template_id, "org_id": org_id}, {"_id": 0})
        if not tpl:
            raise HTTPException(status_code=404, detail="Template not found")
    ids = body.assignee_ids if body.assignee_ids is not None else ([body.assignee_id] if body.assignee_id else [])
    assignee_ids = await clean_people(org_id, ids)
    tags = clean_tags((body.tags or []) + ((tpl or {}).get("tags") or []))
    checklist = [{"id": new_id("ci"), "text": i["text"], "done": False} for i in (tpl or {}).get("checklist") or []]
    project = await db.projects.find_one({"project_id": body.project_id, "org_id": org_id}, {"_id": 0})
    if body.status and body.status not in {x["key"] for x in project_statuses(project)}:
        raise HTTPException(status_code=400, detail="Unknown status for this project")
    st = pick_status(project, body.status, "todo")
    custom_values = {k: v for k, v in clean_custom_values(project, body.custom_values).items() if v is not None}
    repeat = body.repeat or "none"
    recurring_id = new_id("rec") if repeat in ("daily", "weekly", "monthly") else None
    doc = {
        "task_id": new_id("tsk"), "org_id": org_id,
        "project_id": body.project_id, "extra_project_ids": extras, "title": body.title,
        "description": body.description, "status": st["key"], "status_category": st["category"],
        "priority": body.priority, "type": body.type, "points": body.points, "custom_values": custom_values,
        "assignee_id": assignee_ids[0] if assignee_ids else None, "assignee_ids": assignee_ids,
        "watcher_ids": [user["user_id"]], "tags": tags,
        "sprint_id": body.sprint_id,
        "start_date": body.start_date, "due_date": body.due_date,
        "estimate_hours": body.estimate_hours or 0,
        "logged_minutes": 0,
        "recurring_id": recurring_id, "repeat": repeat,
        "created_by": user["user_id"], "created_at": now_utc().isoformat(),
        "updated_at": now_utc().isoformat(),
        "completed_at": now_utc().isoformat() if st["category"] == "done" else None,
        "parent_id": body.parent_id, "checklist": checklist,
    }
    await ensure_can_open(org_id, task_projects(doc), assignee_ids, user)
    await insert_task(doc)
    await log_activity(org_id, doc, user["user_id"], "created")
    if body.parent_id:
        await log_activity(org_id, parent, user["user_id"], "subtask_added", text=body.title)
    for title in (tpl or {}).get("subtasks") or []:
        await insert_task({
            **{k: doc[k] for k in ("org_id", "project_id", "extra_project_ids", "sprint_id", "priority", "type", "created_by")},
            "task_id": new_id("tsk"), "title": title, "description": "",
            "status": pick_status(project, None, "todo")["key"], "status_category": pick_status(project, None, "todo")["category"],
            "points": None, "custom_values": {}, "assignee_id": None, "assignee_ids": [], "watcher_ids": [user["user_id"]], "tags": [],
            "start_date": None, "due_date": None, "estimate_hours": 0, "logged_minutes": 0,
            "recurring_id": None, "repeat": "none", "parent_id": doc["task_id"], "checklist": [],
            "created_at": now_utc().isoformat(), "updated_at": now_utc().isoformat(), "completed_at": None,
        })
    if recurring_id:
        base = body.start_date or local_today().isoformat()
        try:
            base_date = date.fromisoformat(base)
        except ValueError:
            base_date = local_today()
        next_start = _advance_date(base_date, repeat)
        await db.recurring_tasks.insert_one({
            "recurring_id": recurring_id, "org_id": org_id, "project_id": body.project_id, "extra_project_ids": extras,
            "title": body.title, "description": body.description or "",
            "priority": body.priority, "type": body.type,
            "assignee_id": doc["assignee_id"], "assignee_ids": assignee_ids, "tags": tags,
            "sprint_id": body.sprint_id,
            "estimate_hours": body.estimate_hours or 0,
            "frequency": repeat, "next_start": next_start.isoformat(),
            "active": True, "created_by": user["user_id"],
            "created_at": now_utc().isoformat(), "last_spawned_at": None,
        })
    return doc

@api.get("/orgs/{org_id}/recurring")
async def list_recurring(org_id: str, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    q = {"org_id": org_id, "active": True}
    if allowed is not None:
        q["project_id"] = {"$in": allowed}
    return await db.recurring_tasks.find(q, {"_id": 0}).to_list(1000)

@api.delete("/orgs/{org_id}/recurring/{recurring_id}")
async def stop_recurring(org_id: str, recurring_id: str, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    tpl = await db.recurring_tasks.find_one({"recurring_id": recurring_id, "org_id": org_id})
    if not tpl:
        raise HTTPException(status_code=404, detail="Recurring schedule not found")
    await require_project_access(org_id, tpl["project_id"], user)
    await db.recurring_tasks.update_one({"recurring_id": recurring_id, "org_id": org_id}, {"$set": {"active": False}})
    return {"status": "stopped"}

class BulkTaskUpdate(BaseModel):
    task_ids: List[str] = Field(..., min_length=1, max_length=200)
    status: Optional[str] = None
    priority: Optional[Literal["low", "medium", "high", "urgent"]] = None
    sprint_id: Optional[str] = None          # "" moves the tasks to the backlog
    due_date: Optional[str] = Field(None, pattern=r"^(\d{4}-\d{2}-\d{2})?$")  # "" clears it
    add_assignee_ids: List[str] = []
    remove_assignee_ids: List[str] = []

class BulkTaskIds(BaseModel):
    task_ids: List[str] = Field(..., min_length=1, max_length=200)

def _error_text(e: Exception) -> str:
    return e.detail if isinstance(e, HTTPException) else "Could not update"

@api.post("/orgs/{org_id}/bulk/tasks")
async def bulk_update_tasks(org_id: str, body: BulkTaskUpdate, user: dict = Depends(get_current_user), ask_timers: bool = False):
    """Apply one change to many tasks. Each task goes through update_task, so checks,
    activity and notifications are the same as editing it alone. Returns per-task errors."""
    await require_not_guest(org_id, user)
    sprint = None
    if body.sprint_id:
        sprint = await db.sprints.find_one({"sprint_id": body.sprint_id, "org_id": org_id}, {"_id": 0})
        if not sprint:
            raise HTTPException(status_code=404, detail="Sprint not found")
    if ask_timers and body.status is not None:  # ask once, before anything changes
        finishing = []
        for task_id in dict.fromkeys(body.task_ids):
            try:
                task = await require_task_access(org_id, task_id, user)
            except HTTPException:
                continue  # reported below
            project = await db.projects.find_one({"project_id": task["project_id"]}, {"_id": 0})
            st = pick_status(project, body.status)
            if st["key"] == body.status and st["category"] == "done":
                finishing.append(task)
        await _ask_before_stopping_timers(org_id, finishing, user["user_id"])
    updated, errors, stopped = [], [], None
    for task_id in dict.fromkeys(body.task_ids):
        try:
            task = await require_task_access(org_id, task_id, user)
            changes = {}
            if body.status is not None:
                changes["status"] = body.status
            if body.priority is not None:
                changes["priority"] = body.priority
            if body.sprint_id is not None:
                if sprint and sprint["project_id"] != task["project_id"]:
                    raise HTTPException(status_code=400, detail=f"Sprint “{sprint['name']}” is in another project")
                changes["sprint_id"] = body.sprint_id or None
            if body.due_date is not None:
                changes["due_date"] = body.due_date or None
            if body.add_assignee_ids or body.remove_assignee_ids:
                ids = [i for i in task_assignees(task) if i not in body.remove_assignee_ids]
                changes["assignee_ids"] = ids + [i for i in body.add_assignee_ids if i not in ids]
            if changes:
                result = await update_task(org_id, task_id, TaskUpdate(**changes), user)
                stopped = result.get("timer_stopped") or stopped
            updated.append(task_id)
        except Exception as e:  # report and go on with the other tasks
            errors.append({"task_id": task_id, "detail": _error_text(e)})
    return {"updated": updated, "errors": errors, "timer_stopped": stopped}

@api.post("/orgs/{org_id}/bulk/tasks/delete")
async def bulk_delete_tasks(org_id: str, body: BulkTaskIds, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    deleted, errors = [], []
    for task_id in dict.fromkeys(body.task_ids):
        try:
            if await db.tasks.find_one({"task_id": task_id, "org_id": org_id}, {"_id": 1}):  # may be gone with its parent
                await delete_task(org_id, task_id, user)
            deleted.append(task_id)
        except Exception as e:
            errors.append({"task_id": task_id, "detail": _error_text(e)})
    return {"deleted": deleted, "errors": errors}

@api.patch("/orgs/{org_id}/tasks/{task_id}")
async def update_task(org_id: str, task_id: str, body: TaskUpdate, user: dict = Depends(get_current_user), ask_timers: bool = False):
    await require_not_guest(org_id, user)
    task = await require_task_access(org_id, task_id, user)
    updates = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None or k in TASK_NULLABLE}
    # assignee_id stays in step with assignee_ids (its first entry) for older readers.
    if "assignee_ids" in updates:
        updates["assignee_ids"] = await clean_people(org_id, updates["assignee_ids"])
        updates["assignee_id"] = updates["assignee_ids"][0] if updates["assignee_ids"] else None
    elif "assignee_id" in updates:
        updates["assignee_ids"] = await clean_people(org_id, [updates["assignee_id"]] if updates["assignee_id"] else [])
        updates["assignee_id"] = updates["assignee_ids"][0] if updates["assignee_ids"] else None
    if "watcher_ids" in updates:
        updates["watcher_ids"] = await clean_people(org_id, updates["watcher_ids"])
    if "tags" in updates:
        updates["tags"] = clean_tags(updates["tags"])
    moving = "project_id" in updates and updates["project_id"] != task["project_id"]
    if "project_id" in updates and not moving:
        del updates["project_id"]
    main, old_extras = updates.get("project_id", task["project_id"]), task.get("extra_project_ids") or []
    extras = old_extras
    if "extra_project_ids" in updates:
        extras = await clean_extra_projects(org_id, updates.pop("extra_project_ids"), user, old_extras)
    extras = [p for p in extras if p != main]
    if set(extras) != set(old_extras):
        if task.get("parent_id"):
            raise HTTPException(status_code=400, detail="Change the parent task instead")
        updates["extra_project_ids"] = extras
    target = await db.projects.find_one({"project_id": updates.get("project_id", task["project_id"]), "org_id": org_id}, {"_id": 0})
    if "status" in updates and updates["status"] not in {x["key"] for x in project_statuses(target)}:
        raise HTTPException(status_code=400, detail="Unknown status for this project")
    if moving and "status" not in updates:  # keep the status if the new project has it, else its category
        updates["status"] = pick_status(target, task.get("status"), status_category(task))["key"]
    if "status" in updates:
        updates["status_category"] = pick_status(target, updates["status"])["category"]
        if updates["status_category"] == "done" and not is_done(task):
            updates["completed_at"] = now_utc().isoformat()
        elif updates["status_category"] != "done":
            updates["completed_at"] = None
    custom_changes = {}
    if moving:
        updates["custom_values"] = {}  # fields belong to a project
    elif "custom_values" in updates:
        custom_changes = clean_custom_values(target, updates.pop("custom_values"))
        updates.update({f"custom_values.{k}": v for k, v in custom_changes.items()})
    if moving:
        if task.get("parent_id"):
            raise HTTPException(status_code=400, detail="Move the parent task instead")
        await require_main_project(org_id, task, user)
        await require_project_access(org_id, updates["project_id"], user)
        # Sprints belong to one project: keep the sprint only if it is in the new project.
        sid = updates.get("sprint_id")
        if not sid or not await db.sprints.find_one({"sprint_id": sid, "project_id": updates["project_id"]}):
            updates["sprint_id"] = None
    updates["updated_at"] = now_utc().isoformat()
    if updates.get("sprint_id"):
        updates["former_sprint_name"] = None
    people = updates.get("assignee_ids", task_assignees(task))
    if moving or set(old_extras) - set(extras):  # subtasks come along; nobody assigned may lose access
        async for sub in db.tasks.find({"org_id": org_id, "parent_id": task_id}, {"_id": 0, "assignee_ids": 1, "assignee_id": 1}):
            people = people + task_assignees(sub)
        people = await clean_people(org_id, people)
    else:
        people = [i for i in people if i not in task_assignees(task)]
    await ensure_can_open(org_id, [main, *extras], people, user)
    if ask_timers and updates.get("status_category") == "done":
        await _ask_before_stopping_timers(org_id, [task], user["user_id"])
    result = await db.tasks.update_one({"task_id": task_id, "org_id": org_id}, {"$set": updates})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Task not found")
    if "extra_project_ids" in updates:
        await db.tasks.update_many({"org_id": org_id, "parent_id": task_id}, {"$set": {"extra_project_ids": extras}})
    if moving:  # subtasks follow their parent; all get numbers in the new project, old keys keep working
        old_key = (await db.projects.find_one({"project_id": task["project_id"]}, {"_id": 0, "key": 1}) or {}).get("key")
        async def renumber(t):
            keys = (t.get("former_keys") or []) + ([f"{old_key}-{t['number']}"] if old_key and t.get("number") else [])
            await db.tasks.update_one({"task_id": t["task_id"]}, {"$set": {"number": await next_task_number(updates["project_id"]), "former_keys": keys}})
        await renumber(task)
        async for sub in db.tasks.find({"org_id": org_id, "parent_id": task_id}, {"_id": 0}):
            sst = pick_status(target, sub.get("status"), status_category(sub))
            await db.tasks.update_one({"task_id": sub["task_id"]}, {"$set": {
                "project_id": updates["project_id"], "sprint_id": updates["sprint_id"],
                "status": sst["key"], "status_category": sst["category"], "custom_values": {}}})
            await renumber(sub)
    updated = await db.tasks.find_one({"task_id": task_id}, {"_id": 0})
    before = {**task, "assignee_ids": task_assignees(task), "tags": task.get("tags") or [], "extra_project_ids": old_extras}
    for f in ACTIVITY_FIELDS:
        if f in updates and updates[f] != before.get(f):
            if f == "description":  # long text: record that it changed, not the text
                await log_activity(org_id, updated, user["user_id"], "updated", field=f)
            else:
                await log_activity(org_id, updated, user["user_id"], "updated", field=f, old=before.get(f), new=updates[f])
    if "checklist" in updates:
        for action, text in checklist_changes(task.get("checklist"), updates["checklist"]):
            await log_activity(org_id, updated, user["user_id"], action, text=text)
    names = {f["id"]: f["name"] for f in (target or {}).get("custom_fields") or []}
    for fid, v in custom_changes.items():
        if v != (task.get("custom_values") or {}).get(fid):
            await log_activity(org_id, updated, user["user_id"], "custom_field_updated", text=names.get(fid, fid), new=v)
    if updates.get("status_category") == "done":
        stopped = await _stop_task_timers(org_id, updated, user["user_id"])
        updated = {**await db.tasks.find_one({"task_id": task_id}, {"_id": 0}), "timer_stopped": stopped}  # with the time just saved
    return updated

@api.post("/orgs/{org_id}/tasks/{task_id}/watch")
async def watch_task(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_task_access(org_id, task_id, user)  # guests may follow tasks too
    await db.tasks.update_one({"task_id": task_id, "org_id": org_id}, {"$addToSet": {"watcher_ids": user["user_id"]}})
    return await db.tasks.find_one({"task_id": task_id}, {"_id": 0})

@api.delete("/orgs/{org_id}/tasks/{task_id}/watch")
async def unwatch_task(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_task_access(org_id, task_id, user)
    await db.tasks.update_one({"task_id": task_id, "org_id": org_id}, {"$pull": {"watcher_ids": user["user_id"]}})
    return await db.tasks.find_one({"task_id": task_id}, {"_id": 0})

@api.post("/orgs/{org_id}/tasks/{task_id}/dependencies")
async def add_dependency(org_id: str, task_id: str, body: DependencyCreate, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    task = await require_task_access(org_id, task_id, user)
    other = await require_task_access(org_id, body.depends_on, user)
    if other["task_id"] == task_id:
        raise HTTPException(status_code=400, detail="A task cannot wait on itself")
    # Refuse a cycle: walk what `other` waits on and make sure this task is not in it.
    seen, frontier = set(), [other["task_id"]]
    while frontier:
        docs = await db.tasks.find({"org_id": org_id, "task_id": {"$in": frontier}}, {"_id": 0, "blocked_by": 1}).to_list(1000)
        frontier = [d for doc in docs for d in doc.get("blocked_by") or [] if d not in seen]
        if task_id in frontier:
            raise HTTPException(status_code=400, detail="That would make the two tasks wait on each other")
        seen.update(frontier)
    if other["task_id"] not in (task.get("blocked_by") or []):
        await db.tasks.update_one({"task_id": task_id}, {"$addToSet": {"blocked_by": other["task_id"]}})
        await log_activity(org_id, task, user["user_id"], "waiting_on_added", text=other["title"])
        await log_activity(org_id, other, user["user_id"], "blocking_added", text=task["title"])
    return await db.tasks.find_one({"task_id": task_id}, {"_id": 0})

@api.delete("/orgs/{org_id}/tasks/{task_id}/dependencies/{other_id}")
async def remove_dependency(org_id: str, task_id: str, other_id: str, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    task = await require_task_access(org_id, task_id, user)
    if other_id in (task.get("blocked_by") or []):
        await db.tasks.update_one({"task_id": task_id}, {"$pull": {"blocked_by": other_id}})
        other = await db.tasks.find_one({"task_id": other_id, "org_id": org_id}, {"_id": 0})
        await log_activity(org_id, task, user["user_id"], "waiting_on_removed", text=(other or {}).get("title", "a deleted task"))
    return await db.tasks.find_one({"task_id": task_id}, {"_id": 0})

COPY_FIELDS = ("project_id", "extra_project_ids", "description", "priority", "type", "assignee_id", "assignee_ids",
               "sprint_id", "start_date", "due_date", "estimate_hours", "tags", "points", "custom_values")

@api.post("/orgs/{org_id}/tasks/{task_id}/duplicate")
async def duplicate_task(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    src = await require_task_access(org_id, task_id, user)
    now = now_utc().isoformat()
    first = pick_status(await db.projects.find_one({"project_id": src["project_id"]}, {"_id": 0}), None, "todo")

    def copy(t: dict, title: str, parent_id: Optional[str]) -> dict:
        return {
            **{k: t.get(k) for k in COPY_FIELDS}, "assignee_ids": task_assignees(t), "tags": t.get("tags") or [],
            "task_id": new_id("tsk"), "org_id": org_id, "title": title,
            "status": first["key"], "status_category": first["category"],
            "parent_id": parent_id, "logged_minutes": 0, "recurring_id": None, "repeat": "none",
            "checklist": [{**i, "done": False} for i in t.get("checklist") or []],
            "watcher_ids": [user["user_id"]], "created_by": user["user_id"],
            "created_at": now, "updated_at": now, "completed_at": None,
        }

    doc = copy(src, f"{src['title']} (copy)", src.get("parent_id"))
    await insert_task(doc)
    if not src.get("parent_id"):
        subs = await db.tasks.find({"org_id": org_id, "parent_id": task_id}, {"_id": 0}).to_list(1000)
        for st in subs:
            await insert_task(copy(st, st["title"], doc["task_id"]))
    doc.pop("_id", None)
    await log_activity(org_id, doc, user["user_id"], "duplicated", text=src["title"])
    return doc

# ----------------------
# Attachments (files on the server's disk, metadata in Mongo)
# ----------------------
UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR", "/data/uploads"))
MAX_ATTACHMENT = 25 * 1024 * 1024
ORG_ATTACHMENT_QUOTA = int(os.environ.get("ATTACHMENT_QUOTA_MB", "2048")) * 1024 * 1024
# Shown in the browser; everything else downloads. SVG and HTML never render inline.
INLINE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"}

def _attachment_path(org_id: str, attachment_id: str) -> Path:
    return UPLOAD_DIR / org_id / attachment_id  # ids only: no user text in the path

def _clean_filename(name: str) -> str:
    name = Path(name or "file").name
    name = "".join(ch for ch in name if ch.isprintable() and ch not in '"\\/')
    return name.strip()[:200] or "file"

async def delete_attachments(org_id: str, ids: list, field: str = "task_id"):
    """Delete the files of the tasks (or, with field="doc_id", the docs) given."""
    async for a in db.attachments.find({"org_id": org_id, field: {"$in": ids}}, {"_id": 0}):
        _attachment_path(org_id, a["attachment_id"]).unlink(missing_ok=True)
    await db.attachments.delete_many({"org_id": org_id, field: {"$in": ids}})

async def _store_upload(org_id: str, file: UploadFile) -> tuple:
    """Stream an upload to disk within the size limit and the workspace quota. Returns (attachment_id, size)."""
    used = await db.attachments.aggregate([{"$match": {"org_id": org_id}}, {"$group": {"_id": None, "n": {"$sum": "$size"}}}]).to_list(1)
    used = used[0]["n"] if used else 0
    aid = new_id("att")
    path = _attachment_path(org_id, aid)
    path.parent.mkdir(parents=True, exist_ok=True)
    size = 0
    try:
        # Stream to disk and stop as soon as a limit is passed.
        with open(path, "wb") as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_ATTACHMENT:
                    raise HTTPException(status_code=413, detail="File too large (max 25 MB)")
                if used + size > ORG_ATTACHMENT_QUOTA:
                    raise HTTPException(status_code=413, detail="This workspace has used its file storage")
                out.write(chunk)
        if size == 0:
            raise HTTPException(status_code=400, detail="Empty file")
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return aid, size

def _attachment_meta(org_id: str, aid: str, size: int, file: UploadFile, user: dict, **owner) -> dict:
    return {
        "attachment_id": aid, "org_id": org_id, "task_id": None, **owner,
        "filename": _clean_filename(file.filename), "size": size,
        "content_type": (file.content_type or "application/octet-stream")[:100],
        "uploaded_by": user["user_id"], "created_at": now_utc().isoformat(),
    }

def _attachment_response(a: dict):
    path = _attachment_path(a["org_id"], a["attachment_id"])
    if not path.exists():
        raise HTTPException(status_code=404, detail="Attachment not found")
    inline = a["content_type"] in INLINE_TYPES
    return FileResponse(
        path, filename=a["filename"],
        media_type=a["content_type"] if inline else "application/octet-stream",
        content_disposition_type="inline" if inline else "attachment",
        headers={"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "private, max-age=3600"},
    )

@api.get("/orgs/{org_id}/tasks/{task_id}/attachments")
async def list_attachments(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_task_access(org_id, task_id, user)
    return await db.attachments.find({"org_id": org_id, "task_id": task_id}, {"_id": 0}).sort("created_at", -1).to_list(500)

@api.post("/orgs/{org_id}/tasks/{task_id}/attachments")
async def upload_attachment(org_id: str, task_id: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    task = await require_task_access(org_id, task_id, user)
    aid, size = await _store_upload(org_id, file)
    doc = _attachment_meta(org_id, aid, size, file, user, task_id=task_id)
    await db.attachments.insert_one(dict(doc))
    await log_activity(org_id, task, user["user_id"], "attachment_added", text=doc["filename"])
    return doc

@api.get("/orgs/{org_id}/tasks/{task_id}/attachments/{attachment_id}")
async def download_attachment(org_id: str, task_id: str, attachment_id: str, user: dict = Depends(get_current_user)):
    await require_task_access(org_id, task_id, user)
    a = await db.attachments.find_one({"attachment_id": attachment_id, "task_id": task_id, "org_id": org_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Attachment not found")
    return _attachment_response(a)

@api.delete("/orgs/{org_id}/tasks/{task_id}/attachments/{attachment_id}")
async def delete_attachment(org_id: str, task_id: str, attachment_id: str, user: dict = Depends(get_current_user)):
    m = await require_not_guest(org_id, user)
    task = await require_task_access(org_id, task_id, user)
    a = await db.attachments.find_one({"attachment_id": attachment_id, "task_id": task_id, "org_id": org_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Attachment not found")
    if a["uploaded_by"] != user["user_id"] and m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only the uploader or an admin can delete this file")
    _attachment_path(org_id, attachment_id).unlink(missing_ok=True)
    await db.attachments.delete_one({"attachment_id": attachment_id})
    await log_activity(org_id, task, user["user_id"], "attachment_removed", text=a["filename"])
    return {"ok": True}

# ----------------------
# Task templates
# ----------------------
@api.get("/orgs/{org_id}/task-templates")
async def list_templates(org_id: str, user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    return await db.task_templates.find({"org_id": org_id}, {"_id": 0}).sort("name", 1).to_list(500)

@api.post("/orgs/{org_id}/task-templates")
async def create_template(org_id: str, body: TemplateCreate, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    t = await require_task_access(org_id, body.task_id, user)
    subs = await db.tasks.find({"org_id": org_id, "parent_id": body.task_id}, {"_id": 0, "title": 1}).to_list(1000)
    doc = {
        "template_id": new_id("tpl"), "org_id": org_id, "name": body.name,
        "title": t["title"], "description": t.get("description") or "",
        "priority": t.get("priority", "medium"), "type": t.get("type", "task"),
        "estimate_hours": t.get("estimate_hours") or 0, "tags": t.get("tags") or [],
        "checklist": [{"text": i["text"]} for i in t.get("checklist") or []],
        "subtasks": [s["title"] for s in subs],
        "created_by": user["user_id"], "created_at": now_utc().isoformat(),
    }
    await db.task_templates.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc

@api.delete("/orgs/{org_id}/task-templates/{template_id}")
async def delete_template(org_id: str, template_id: str, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    await db.task_templates.delete_one({"template_id": template_id, "org_id": org_id})
    return {"ok": True}

# ----------------------
# Notifications (in-app)
# ----------------------
@api.get("/orgs/{org_id}/notifications")
async def list_notifications(org_id: str, kind: Literal["all", "unread", "mention", "assigned", "deadline"] = "all",
                             before: Optional[str] = None, limit: int = 40, user: dict = Depends(get_current_user)):
    """The user's notifications, newest first. Page with `before` = the last created_at."""
    await ensure_member(org_id, user["user_id"])
    q = {"org_id": org_id, "user_id": user["user_id"]}
    unread = await db.notifications.count_documents({**q, "read": False})
    if kind == "unread":
        q["read"] = False
    elif kind != "all":
        q["kind"] = kind
    if before:
        q["created_at"] = {"$lt": before}
    limit = max(1, min(limit, 100))
    items = await db.notifications.find(q, {"_id": 0}).sort("created_at", -1).to_list(limit)
    return {"items": items, "unread": unread, "next_before": items[-1]["created_at"] if len(items) == limit else None}

@api.post("/orgs/{org_id}/notifications/read")
async def read_notifications(org_id: str, body: NotificationsRead, user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    q = {"org_id": org_id, "user_id": user["user_id"], "read": False}
    if body.ids:
        q["notification_id"] = {"$in": body.ids}
    await db.notifications.update_many(q, {"$set": {"read": True}})
    return {"ok": True}

@api.get("/orgs/{org_id}/tasks/{task_id}/activity")
async def task_activity(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_task_access(org_id, task_id, user)
    return await db.task_activity.find({"org_id": org_id, "task_id": task_id}, {"_id": 0}).sort("created_at", 1).to_list(1000)

@api.delete("/orgs/{org_id}/tasks/{task_id}")
async def delete_task(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    task = await require_task_access(org_id, task_id, user)
    await require_main_project(org_id, task, user)
    # Subtasks go with their parent.
    subs = await db.tasks.find({"org_id": org_id, "parent_id": task_id}, {"_id": 0, "task_id": 1}).to_list(1000)
    ids = [task_id] + [t["task_id"] for t in subs]
    await db.tasks.delete_many({"org_id": org_id, "task_id": {"$in": ids}})
    await db.time_entries.delete_many({"task_id": {"$in": ids}})
    # The task's history stays for the workspace log; no one is notified about a task that is gone.
    await db.task_activity.insert_one({
        "activity_id": new_id("act"), "org_id": org_id, "task_id": task_id,
        "project_id": task.get("project_id"), "extra_project_ids": task.get("extra_project_ids") or [], "task_title": task.get("title"),
        "user_id": user["user_id"], "action": "deleted", "count": len(subs), "created_at": now_utc().isoformat(),
    })
    await db.notifications.delete_many({"task_id": {"$in": ids}})
    await db.tasks.update_many({"org_id": org_id, "blocked_by": {"$in": ids}}, {"$pull": {"blocked_by": {"$in": ids}}})
    await delete_attachments(org_id, ids)
    return {"ok": True}

# ----------------------
# Time tracking
# ----------------------
@api.get("/orgs/{org_id}/time-entries")
async def list_time_entries(org_id: str, task_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    q = {"org_id": org_id}
    if task_id:
        await require_task_access(org_id, task_id, user)
        q["task_id"] = task_id
    elif allowed is not None:
        tasks = await db.tasks.find({"org_id": org_id} | in_projects(allowed), {"_id": 0}).to_list(5000)
        q["task_id"] = {"$in": [t["task_id"] for t in tasks]}
    return await db.time_entries.find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)

@api.post("/orgs/{org_id}/time-entries")
async def create_time_entry(org_id: str, body: TimeEntryCreate, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    task = await require_task_access(org_id, body.task_id, user)
    doc = {
        "entry_id": new_id("te"), "org_id": org_id,
        "task_id": body.task_id, "user_id": user["user_id"],
        "minutes": body.minutes, "note": body.note,
        "date": body.date or local_today().isoformat(),
        "created_at": now_utc().isoformat()
    }
    await db.time_entries.insert_one(dict(doc))
    await db.tasks.update_one({"task_id": body.task_id, "org_id": org_id}, {"$inc": {"logged_minutes": body.minutes}})
    await log_activity(org_id, task, user["user_id"], "time_logged", quiet=True, minutes=body.minutes, date=doc["date"], text=body.note or "")
    doc.pop("_id", None)
    return doc

@api.get("/orgs/{org_id}/timesheet")
async def timesheet(org_id: str, start: str, end: str, user_id: Optional[str] = None, project_id: Optional[str] = None,
                    include_running: bool = False, user: dict = Depends(get_current_user)):
    """Time entries between two dates (inclusive) with their task and project. include_running adds
    each running timer as an unsaved entry with its time so far (running: true).
    Members see only their own time; owners, admins and managers see everyone's in their projects."""
    m = await require_not_guest(org_id, user)
    try:
        d0, d1 = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        raise HTTPException(status_code=400, detail="start and end must be YYYY-MM-DD")
    if d1 < d0 or (d1 - d0).days > 366:
        raise HTTPException(status_code=400, detail="Choose a range of up to one year")
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    if project_id and allowed is not None and project_id not in allowed:
        raise HTTPException(status_code=403, detail="No access to this project")
    tq = {"org_id": org_id}
    if project_id:
        tq |= in_projects([project_id])
    elif allowed is not None:
        tq |= in_projects(allowed)
    tasks = {t["task_id"]: t async for t in db.tasks.find(tq, {"_id": 0, "task_id": 1, "title": 1, "project_id": 1, "extra_project_ids": 1})}
    q = {"org_id": org_id, "date": {"$gte": start, "$lte": end}, "task_id": {"$in": list(tasks)}}
    if m["role"] == "member":
        q["user_id"] = user["user_id"]
    elif user_id:
        q["user_id"] = user_id
    entries = await db.time_entries.find(q, {"_id": 0}).sort([("date", 1), ("created_at", 1)]).to_list(20000)
    if include_running:
        timers = {}  # one per person, the one that stopping would save
        async for t in db.active_timers.find({k: v for k, v in q.items() if k in ("org_id", "user_id")}, {"_id": 0}):
            timers.setdefault(t["user_id"], t)
        running = [{**timer_entry(t), "running": True} for t in timers.values() if t["task_id"] in tasks]
        entries += [e for e in running if start <= e["date"] <= end]
    for e in entries:
        e["task_title"] = tasks[e["task_id"]]["title"]
        e["project_id"] = visible_project(tasks[e["task_id"]], allowed)
    return entries

async def _own_entry(org_id: str, entry_id: str, user: dict) -> dict:
    """The entry, if the user logged it or is an owner/admin."""
    m = await require_not_guest(org_id, user)
    e = await db.time_entries.find_one({"entry_id": entry_id, "org_id": org_id}, {"_id": 0})
    if not e:
        raise HTTPException(status_code=404, detail="Time entry not found")
    if e["user_id"] != user["user_id"] and m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only the person who logged this time or an admin can change it")
    e["_task"] = await require_task_access(org_id, e["task_id"], user)
    return e

@api.patch("/orgs/{org_id}/time-entries/{entry_id}")
async def update_time_entry(org_id: str, entry_id: str, body: TimeEntryUpdate, user: dict = Depends(get_current_user)):
    e = await _own_entry(org_id, entry_id, user)
    task = e.pop("_task")
    changes = {k: v for k, v in body.model_dump(exclude_none=True).items() if v != e.get(k)}
    if e.pop("needs_review", None):  # saving it, changed or not, is the check
        await db.time_entries.update_one({"entry_id": entry_id}, {"$unset": {"needs_review": ""}})
    if changes:
        await db.time_entries.update_one({"entry_id": entry_id}, {"$set": changes})
        if "minutes" in changes:
            await db.tasks.update_one({"task_id": e["task_id"], "org_id": org_id}, {"$inc": {"logged_minutes": changes["minutes"] - e["minutes"]}})
        await log_activity(org_id, task, user["user_id"], "time_updated", quiet=True,
                           old={k: e.get(k) for k in changes}, new=changes, owner_id=e["user_id"])
    return {**e, **changes}

@api.delete("/orgs/{org_id}/time-entries/{entry_id}")
async def delete_time_entry(org_id: str, entry_id: str, user: dict = Depends(get_current_user)):
    e = await _own_entry(org_id, entry_id, user)
    task = e.pop("_task")
    await db.time_entries.delete_one({"entry_id": entry_id})
    await db.tasks.update_one({"task_id": e["task_id"], "org_id": org_id}, {"$inc": {"logged_minutes": -e["minutes"]}})
    await log_activity(org_id, task, user["user_id"], "time_deleted", quiet=True,
                       minutes=e["minutes"], date=e["date"], owner_id=e["user_id"])
    return {"ok": True}

# frontend/src/lib/tasks.js repeats these limits.
TIMER_ASK = timedelta(hours=2)   # the app asks "still working?" this long after the start or the last yes
TIMER_MAX = timedelta(hours=6)   # a timer stops on its own here
REMIND_EVERY = timedelta(hours=1)

def parse_utc(iso: str) -> datetime:
    at = datetime.fromisoformat(iso)
    return at if at.tzinfo else at.replace(tzinfo=timezone.utc)

def timer_entry(t: dict, until: Optional[datetime] = None) -> dict:
    """The time entry a running timer makes when it stops now, or when it stopped at `until`.
    Never longer than TIMER_MAX; an entry that reaches it is marked for its owner to check."""
    started = parse_utc(t["started_at"])
    ran = (until or now_utc()) - started
    return {
        "entry_id": new_id("te"), "org_id": t["org_id"],
        "task_id": t["task_id"], "user_id": t["user_id"],
        "minutes": max(1, int(min(ran, TIMER_MAX).total_seconds() // 60)), "note": "Timer",
        "date": started.astimezone(APP_TZ).date().isoformat(),
        "created_at": now_utc().isoformat(),
        **({"needs_review": True} if ran >= TIMER_MAX else {}),
    }

async def _finish_timer(org_id: str, user_id: str, task_id: Optional[str] = None,
                        until: Optional[datetime] = None, started_at: Optional[str] = None) -> Optional[dict]:
    """Stop the user's running timer and save its time, up to `until` when given, as an entry.
    With task_id or started_at, only a timer on that task or started at that moment."""
    q = {"org_id": org_id, "user_id": user_id, **({"task_id": task_id} if task_id else {}),
         **({"started_at": started_at} if started_at else {})}
    t = await db.active_timers.find_one_and_delete(q, {"_id": 0})
    if not t:
        return None
    # Double clicks used to start several timers at once; the copies cover the same time.
    await db.active_timers.delete_many(q)
    entry = timer_entry(t, until)
    minutes = entry["minutes"]
    task = await db.tasks.find_one({"task_id": t["task_id"], "org_id": org_id}, {"_id": 0})
    if task:  # the task may have been deleted while the timer ran
        await db.time_entries.insert_one(dict(entry))
        await db.tasks.update_one({"task_id": t["task_id"], "org_id": org_id}, {"$inc": {"logged_minutes": minutes}})
        await log_activity(org_id, task, user_id, "time_logged", quiet=True, minutes=minutes, date=entry["date"], text="Timer")
    entry.pop("_id", None)
    return entry

async def _ask_before_stopping_timers(org_id: str, tasks: List[dict], user_id: str):
    """409 naming the other people timing these tasks, so the app can ask before marking them done."""
    ids = [t["task_id"] for t in tasks]
    others = await db.active_timers.distinct("user_id", {"org_id": org_id, "task_id": {"$in": ids}, "user_id": {"$ne": user_id}})
    if not others:
        return
    people = await db.users.find({"user_id": {"$in": others}}, {"_id": 0, "name": 1, "email": 1}).sort("name", 1).to_list(None)
    names = [p.get("name") or p["email"] for p in people] or ["Someone"]
    who = names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"
    what = "this task" if len(tasks) == 1 else "the selected tasks"
    raise HTTPException(status_code=409, detail={"code": "timers_running", "msg": (
        f"{who} {'is' if len(names) == 1 else 'are'} still timing {what}. Mark as done and stop {'that timer' if len(names) == 1 else 'those timers'}?")})

async def _stop_task_timers(org_id: str, task: dict, actor_id: Optional[str], actor_name: Optional[str] = None) -> Optional[dict]:
    """A finished task stops everyone's timer on it. Others are told; returns the actor's own saved entry."""
    mine = None
    for uid in await db.active_timers.distinct("user_id", {"org_id": org_id, "task_id": task["task_id"]}):
        entry = await _finish_timer(org_id, uid, task["task_id"])
        if entry and uid == actor_id:
            mine = entry
        elif entry:
            await db.notifications.insert_one({
                "notification_id": new_id("ntf"), "org_id": org_id, "user_id": uid, "actor_id": actor_id,
                "task_id": task["task_id"], "task_title": task.get("title"), "kind": "update", "read": False,
                "activity": {"action": "timer_stopped", "minutes": entry["minutes"], **({"actor_name": actor_name} if actor_name else {})},
                "created_at": now_utc().isoformat(),
            })
    return mine

async def _notify_timer_owner(t: dict, activity: dict, actor_id: Optional[str] = None):
    task = await db.tasks.find_one({"task_id": t["task_id"], "org_id": t["org_id"]}, {"_id": 0, "title": 1})
    if task:
        await db.notifications.insert_one({
            "notification_id": new_id("ntf"), "org_id": t["org_id"], "user_id": t["user_id"], "actor_id": actor_id,
            "task_id": t["task_id"], "task_title": task.get("title"), "kind": "update", "read": False,
            "activity": activity, "created_at": now_utc().isoformat(),
        })

async def _stop_overdue_timers():
    """Stop every timer that has run for TIMER_MAX and tell its owner to check the saved time."""
    cutoff = (now_utc() - TIMER_MAX).isoformat()
    for t in await db.active_timers.find({"started_at": {"$lte": cutoff}}, {"_id": 0}).to_list(None):
        # started_at: the owner may have switched to a new timer since the query.
        entry = await _finish_timer(t["org_id"], t["user_id"], started_at=t["started_at"])
        if entry:
            await _notify_timer_owner(t, {"action": "timer_auto_stopped", "minutes": entry["minutes"]})

async def _timer_sweeper():
    while True:
        try:
            await _stop_overdue_timers()
        except Exception:
            logger.exception("Stopping overdue timers failed")
        await asyncio.sleep(60)

# active timer
@api.get("/orgs/{org_id}/timer")
async def get_timer(org_id: str, user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    t = await db.active_timers.find_one({"org_id": org_id, "user_id": user["user_id"]}, {"_id": 0})
    return t or {}

async def _begin_task(org_id: str, task: dict, user_id: str):
    """Working on a task that is not started, or was done, moves it to its project's first active status."""
    if status_category(task) == "active":
        return
    st = pick_status(await db.projects.find_one({"project_id": task["project_id"]}, {"_id": 0}), None, "active")
    if st["category"] != "active":  # the project has no active status
        return
    changes = {"status": st["key"], "status_category": st["category"], "updated_at": now_utc().isoformat(), "completed_at": None}
    # Matching the old status keeps simultaneous starts from logging the change twice.
    r = await db.tasks.update_one({"task_id": task["task_id"], "org_id": org_id, "status": task.get("status")}, {"$set": changes})
    if r.modified_count:
        await log_activity(org_id, {**task, **changes}, user_id, "updated", field="status", old=task.get("status"), new=st["key"])

@api.post("/orgs/{org_id}/timer/start")
async def start_timer(org_id: str, request: Request, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    body = await request.json()
    task_id = body.get("task_id")
    if not task_id:
        raise HTTPException(status_code=400, detail="task_id required")
    task = await require_task_access(org_id, task_id, user)
    await _begin_task(org_id, task, user["user_id"])
    running = await db.active_timers.find_one({"org_id": org_id, "user_id": user["user_id"]}, {"_id": 0})
    if running and running["task_id"] == task_id:
        return {**running, "stopped": None}  # already timing this task
    # Switching tasks: save the time of the timer that was running.
    stopped = await _finish_timer(org_id, user["user_id"])
    doc = {
        "timer_id": new_id("tmr"), "org_id": org_id,
        "user_id": user["user_id"], "task_id": task_id,
        "started_at": now_utc().isoformat()
    }
    try:  # one _id per person, so simultaneous starts cannot leave a second timer running
        await db.active_timers.insert_one({**doc, "_id": f"{org_id}:{user['user_id']}"})
    except DuplicateKeyError:
        doc = await db.active_timers.find_one({"org_id": org_id, "user_id": user["user_id"]}, {"_id": 0}) or doc
    return {**doc, "stopped": stopped}

class TimerStop(BaseModel):
    stopped_at: Optional[AwareDatetime] = None  # when the work really ended; now when left out

@api.post("/orgs/{org_id}/timer/stop")
async def stop_timer(org_id: str, body: Optional[TimerStop] = None, user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    until = body.stopped_at if body else None
    started_at = None
    if until:
        t = await db.active_timers.find_one({"org_id": org_id, "user_id": user["user_id"]}, {"_id": 0})
        if not t:
            raise HTTPException(status_code=404, detail="No active timer")
        started_at = t["started_at"]
        if not parse_utc(started_at) <= until <= now_utc():
            raise HTTPException(status_code=400, detail="Choose a time between the timer's start and now")
    entry = await _finish_timer(org_id, user["user_id"], until=until, started_at=started_at)
    if not entry:
        raise HTTPException(status_code=404, detail="No active timer")
    return entry

@api.post("/orgs/{org_id}/timer/confirm")
async def confirm_timer(org_id: str, user: dict = Depends(get_current_user)):
    """The owner is still working: ask again after TIMER_ASK. Does not move the TIMER_MAX limit."""
    await ensure_member(org_id, user["user_id"])
    t = await db.active_timers.find_one_and_update(
        {"org_id": org_id, "user_id": user["user_id"]}, {"$set": {"confirmed_at": now_utc().isoformat()}},
        projection={"_id": 0}, return_document=ReturnDocument.AFTER)
    if not t:
        raise HTTPException(status_code=404, detail="No active timer")
    return t

def timer_unconfirmed(t: dict) -> bool:
    return now_utc() - parse_utc(t.get("confirmed_at") or t["started_at"]) > TIMER_ASK

def recently_reminded(t: dict) -> bool:
    return bool(t.get("reminded_at")) and now_utc() - parse_utc(t["reminded_at"]) < REMIND_EVERY

@api.post("/orgs/{org_id}/timer/{user_id}/remind")
async def remind_timer(org_id: str, user_id: str, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    """A manager asks someone, in the app and by email, whether their long-running timer is still right."""
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires admin or manager role")
    if user_id == user["user_id"]:
        raise HTTPException(status_code=400, detail="This is your own timer")
    t = await db.active_timers.find_one({"org_id": org_id, "user_id": user_id}, {"_id": 0})
    if not t:
        raise HTTPException(status_code=404, detail="This timer has already stopped")
    if not timer_unconfirmed(t):
        raise HTTPException(status_code=400, detail="This timer was started or confirmed less than 2 hours ago")
    if recently_reminded(t):
        raise HTTPException(status_code=409, detail="Already reminded in the last hour")
    # Matching the old value keeps two managers clicking at once from sending two reminders.
    r = await db.active_timers.update_one(
        {"org_id": org_id, "user_id": user_id, "started_at": t["started_at"], "reminded_at": t.get("reminded_at")},
        {"$set": {"reminded_at": now_utc().isoformat()}})
    if not r.modified_count:
        raise HTTPException(status_code=409, detail="Already reminded in the last hour")
    await _notify_timer_owner(t, {"action": "timer_reminder"}, user["user_id"])
    owner = await db.users.find_one({"user_id": user_id}, {"_id": 0, "email": 1, "name": 1})
    task = await db.tasks.find_one({"task_id": t["task_id"], "org_id": org_id}, {"_id": 0, "title": 1})
    if owner and task:
        subject, html = _timer_reminder_email(name=owner.get("name") or "", sender=user.get("name") or user.get("email") or "Your manager",
                                              title=task["title"], timer=t)
        background.add_task(send_email, to=owner["email"], subject=subject, html=html)
    return {"ok": True}

# ----------------------
# Team Activity (admin/manager only)
# ----------------------
@api.get("/orgs/{org_id}/activity")
async def workspace_activity(org_id: str, user_id: Optional[str] = None, project_id: Optional[str] = None,
                             before: Optional[str] = None, limit: int = 50, user: dict = Depends(get_current_user)):
    """Every task change in the workspace, newest first. Page with `before` = the last created_at."""
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires owner, admin or manager role")
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    q = {"org_id": org_id}
    if allowed is not None:
        q |= in_projects(allowed)
    if project_id:
        if allowed is not None and project_id not in allowed:
            raise HTTPException(status_code=403, detail="No access to this project")
        q |= in_projects([project_id])
    if user_id:
        q["user_id"] = user_id
    if before:
        q["created_at"] = {"$lt": before}
    items = await db.task_activity.find(q, {"_id": 0}).sort("created_at", -1).to_list(max(1, min(limit, 100)))
    ids = list({a["task_id"] for a in items if a.get("task_id")})
    live = {t["task_id"]: t["title"] async for t in db.tasks.find({"org_id": org_id, "task_id": {"$in": ids}}, {"_id": 0, "task_id": 1, "title": 1})}
    for a in items:
        if a.get("task_id"):
            a["task_exists"] = a["task_id"] in live
            a["task_title"] = live.get(a["task_id"]) or a.get("task_title")
    return {"items": items, "next_before": items[-1]["created_at"] if len(items) == max(1, min(limit, 100)) else None}

@api.get("/orgs/{org_id}/team-activity")
async def team_activity(org_id: str, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires admin or manager role")

    memberships = await db.memberships.find({"org_id": org_id}, {"_id": 0}).to_list(500)
    user_ids = [x["user_id"] for x in memberships]
    users = await db.users.find({"user_id": {"$in": user_ids}}, {"_id": 0, "password_hash": 0}).to_list(500)
    umap = {u["user_id"]: u for u in users}
    role_map = {x["user_id"]: x["role"] for x in memberships}

    tasks = await db.tasks.find({"org_id": org_id}, {"_id": 0}).to_list(5000)
    active_timers = await db.active_timers.find({"org_id": org_id}, {"_id": 0}).to_list(500)
    timer_map = {t["user_id"]: t for t in active_timers}
    task_map = {t["task_id"]: t for t in tasks}
    projects = await db.projects.find({"org_id": org_id}, {"_id": 0}).to_list(500)
    project_map = {p["project_id"]: p for p in projects}

    today_iso = local_today().isoformat()  # entries are dated by the team's clock
    week_start = (local_today() - timedelta(days=6)).isoformat()
    sunday = (local_today() + timedelta(days=6 - local_today().weekday())).isoformat()

    entries = await db.time_entries.find(
        {"org_id": org_id, "date": {"$gte": week_start}},
        {"_id": 0}
    ).sort("created_at", -1).to_list(2000)

    now_ts = now_utc()

    rows = []
    for uid in user_ids:
        u = umap.get(uid, {})
        my_tasks = [t for t in tasks if uid in task_assignees(t)]
        active_tasks = [t for t in my_tasks if not is_done(t)]
        in_progress = [t for t in my_tasks if status_category(t) == "active"]
        # This week's load: what is being worked on, due by Sunday, or overdue.
        week_tasks = [t for t in active_tasks if status_category(t) == "active" or (t.get("due_date") and t["due_date"][:10] <= sunday)]
        remaining_min = sum(max(0, (t.get("estimate_hours") or 0) * 60 - (t.get("logged_minutes") or 0)) for t in week_tasks)

        my_entries = [e for e in entries if e.get("user_id") == uid]
        today_min = sum(e["minutes"] for e in my_entries if e.get("date") == today_iso)
        week_min = sum(e["minutes"] for e in my_entries)

        # active timer
        tmr = timer_map.get(uid)
        active_timer = None
        if tmr:
            started = datetime.fromisoformat(tmr["started_at"])
            if started.tzinfo is None:
                started = started.replace(tzinfo=timezone.utc)
            elapsed = max(0, int((now_ts - started).total_seconds()))
            t_task = task_map.get(tmr["task_id"])
            active_timer = {
                "task_id": tmr["task_id"],
                "task_title": t_task.get("title") if t_task else "Unknown task",
                "project_key": project_map.get(t_task.get("project_id"), {}).get("key") if t_task else None,
                "started_at": tmr["started_at"],
                "elapsed_seconds": elapsed,
                "unconfirmed": timer_unconfirmed(tmr),
                "reminded": recently_reminded(tmr),
            }

        # recent activity (last 5 entries)
        recent = []
        for e in my_entries[:5]:
            t_task = task_map.get(e["task_id"])
            recent.append({
                "task_id": e["task_id"],
                "task_title": t_task.get("title") if t_task else "Deleted task",
                "minutes": e["minutes"],
                "date": e.get("date"),
                "note": e.get("note", ""),
                "created_at": e.get("created_at"),
            })

        rows.append({
            "user_id": uid,
            "name": u.get("name"),
            "email": u.get("email"),
            "picture": u.get("picture"),
            "role": role_map.get(uid),
            "active_timer": active_timer,
            "active_count": len(active_tasks),
            "in_progress_tasks": [
                {"task_id": t["task_id"], "title": t["title"], "priority": t.get("priority"),
                 "project_key": project_map.get(t.get("project_id"), {}).get("key"),
                 "due_date": t.get("due_date")}
                for t in in_progress[:5]
            ],
            "estimate_hours": sum(t.get("estimate_hours") or 0 for t in active_tasks),
            "remaining_week_hours": round(remaining_min / 60, 2),
            "week_task_count": len(week_tasks),
            "unestimated_count": sum(1 for t in week_tasks if not t.get("estimate_hours")),
            "logged_today_minutes": today_min,
            "logged_week_minutes": week_min,
            "recent_activity": recent,
        })

    # sort: those with active timer first, then by active count desc
    rows.sort(key=lambda r: (r["active_timer"] is None, -r["active_count"]))
    return {"generated_at": now_ts.isoformat(), "members": rows}


# ----------------------
# Sprint Burndown
# ----------------------
@api.get("/orgs/{org_id}/sprints/{sprint_id}/burndown")
async def sprint_burndown(org_id: str, sprint_id: str, unit: Literal["hours", "points"] = "hours",
                          user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    sprint = await db.sprints.find_one({"sprint_id": sprint_id, "org_id": org_id}, {"_id": 0})
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    tasks = await db.tasks.find({"org_id": org_id, "sprint_id": sprint_id}, {"_id": 0}).to_list(2000)
    size = (lambda t: t.get("points") or 0) if unit == "points" else (lambda t: t.get("estimate_hours") or 0)
    total_hours = sum(size(t) for t in tasks)
    total_points = sum(t.get("points") or 0 for t in tasks)

    if not sprint.get("start_date") or not sprint.get("end_date"):
        return {"sprint_id": sprint_id, "unit": unit, "total_estimate_hours": total_hours, "total_points": total_points, "series": []}

    start_d = datetime.fromisoformat(sprint["start_date"]).date()
    end_d = datetime.fromisoformat(sprint["end_date"]).date()
    days_total = max(1, (end_d - start_d).days)
    today = local_today()

    series = []
    cursor_d = start_d
    while cursor_d <= end_d:
        idx = (cursor_d - start_d).days
        ideal = round(total_hours * (1 - idx / days_total), 2)
        # actual: total - completed_at up to end-of-day
        completed_hours = 0
        for t in tasks:
            done_on = local_day(t.get("completed_at"))
            if not done_on or not is_done(t):
                continue
            if done_on <= cursor_d.isoformat():
                completed_hours += size(t)
        actual = round(total_hours - completed_hours, 2)
        series.append({
            "date": cursor_d.isoformat(),
            "ideal": ideal,
            "actual": actual if cursor_d <= today else None,
        })
        cursor_d = cursor_d + timedelta(days=1)

    completed_count = sum(1 for t in tasks if is_done(t))
    return {
        "sprint_id": sprint_id, "unit": unit,
        "total_points": total_points, "completed_points": sum(t.get("points") or 0 for t in tasks if is_done(t)),
        "sprint_name": sprint.get("name"),
        "start_date": sprint["start_date"],
        "end_date": sprint["end_date"],
        "total_tasks": len(tasks),
        "completed_tasks": completed_count,
        "total_estimate_hours": total_hours,
        "series": series,
    }


# ----------------------
# Task Comments
# ----------------------
import re as _re
MENTION_RE = _re.compile(r"@([\w.+-]+@[\w-]+\.[\w.-]+)")

@api.get("/orgs/{org_id}/docs/test-scenarios")
async def download_test_scenarios(org_id: str, user: dict = Depends(get_current_user)):
    """The manual test scenario workbook, built from test_scenarios.py of the running release."""
    await require_not_guest(org_id, user)
    buf = io.BytesIO()
    test_scenarios.build(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="SprintHub-Test-Scenarios.xlsx"', "Cache-Control": "no-store"})  # before /docs/{doc_id}, which would match it

# ----------------------
# Docs / wiki: pages per project (or for the whole workspace), nested, with revisions
# ----------------------
class DocIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field("Untitled", max_length=200)
    project_id: Optional[str] = None   # None: a workspace doc
    parent_id: Optional[str] = None
    template: Optional[str] = Field(None, max_length=40)
    body: str = Field("", max_length=1_000_000)
    guest_visible: bool = False
    kind: Literal["page", "folder"] = "page"   # files come from POST /docs/upload
    allowed_user_ids: Optional[List[str]] = Field(None, max_length=200)  # None: everyone with access to the location

class DocPatch(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: Optional[str] = Field(None, max_length=200)
    body: Optional[str] = Field(None, max_length=1_000_000)
    project_id: Optional[str] = None     # "" moves it to the workspace
    parent_id: Optional[str] = None      # "" makes it top level
    guest_visible: Optional[bool] = None
    task_ids: Optional[List[str]] = Field(None, max_length=100)
    base_updated_at: Optional[str] = None  # the version the editor started from; stale = 409
    restricted: Optional[bool] = None      # False clears allowed_user_ids
    allowed_user_ids: Optional[List[str]] = Field(None, max_length=200)

DOC_LIST_FIELDS = {"_id": 0, "body": 0}
REVISIONS_KEPT = 50

async def _doc_access(org_id: str, user: dict):
    """(membership, project ids the user may see or None for all)."""
    m = await ensure_member(org_id, user["user_id"])
    return m, await _get_accessible_project_ids(org_id, user["user_id"], m["role"])

def _can_read_doc(doc: dict, m: dict, allowed) -> bool:
    pid = doc.get("project_id")
    if m["role"] == "guest":
        return bool(pid and doc.get("guest_visible") and (allowed is None or pid in allowed))
    return pid is None or allowed is None or pid in allowed

def _passes_restrictions(doc: dict, by_id: dict, m: dict) -> bool:
    """An item restricted to selected people, or inside one, is hidden from everyone else.
    Owners and Admins, and the creator of the restricted item, always pass."""
    if m["role"] in ("owner", "admin"):
        return True
    cur, seen = doc, set()
    while cur and cur["doc_id"] not in seen:
        seen.add(cur["doc_id"])
        ids = cur.get("allowed_user_ids")
        if ids is not None and m["user_id"] not in ids and cur.get("created_by") != m["user_id"]:
            return False
        cur = by_id.get(cur.get("parent_id"))
    return True

def _doc_visible(doc: dict, by_id: dict, m: dict, allowed) -> bool:
    return _can_read_doc(doc, m, allowed) and _passes_restrictions(doc, by_id, m)

async def _ancestors(doc: dict) -> dict:
    """The doc and its ancestors by id, for _passes_restrictions."""
    by_id, cur = {doc["doc_id"]: doc}, doc.get("parent_id")
    while cur and cur not in by_id:
        p = await db.docs.find_one({"doc_id": cur}, {"_id": 0, "body": 0})
        if not p:
            break
        by_id[cur] = p
        cur = p.get("parent_id")
    return by_id

async def _clean_allowed(org_id: str, ids: List[str], user_id: str) -> List[str]:
    """Keep org members only, and always the person saving so they cannot lock themselves out."""
    wanted = list(dict.fromkeys(ids + [user_id]))
    found = {x["user_id"] async for x in db.memberships.find({"org_id": org_id, "user_id": {"$in": wanted}}, {"_id": 0, "user_id": 1})}
    return [u for u in wanted if u in found]

async def _get_doc(org_id: str, doc_id: str, user: dict, write: bool = False):
    m, allowed = await _doc_access(org_id, user)
    doc = await db.docs.find_one({"doc_id": doc_id, "org_id": org_id}, {"_id": 0})
    if not doc or not _doc_visible(doc, await _ancestors(doc), m, allowed):
        raise HTTPException(status_code=404, detail="Doc not found")
    if write and m["role"] == "guest":
        raise HTTPException(status_code=403, detail="Guests have read-only access")
    return doc, m, allowed

async def _log_doc(org_id: str, doc: dict, user_id: str, action: str):
    await db.task_activity.insert_one({
        "activity_id": new_id("act"), "org_id": org_id, "task_id": None, "doc_id": doc["doc_id"],
        "doc_title": doc.get("title"), "project_id": doc.get("project_id"),
        "user_id": user_id, "action": action, "created_at": now_utc().isoformat(),
    })

async def _save_revision(doc: dict, user_id: str) -> bool:
    """Snapshot the doc. Saves by the same person within 10 minutes fold into one revision.
    Returns True when a new revision was started. Folders and files keep no revisions."""
    if doc.get("kind", "page") != "page":
        return True
    now = now_utc()
    last = await db.doc_revisions.find_one({"doc_id": doc["doc_id"]}, {"_id": 0}, sort=[("at", -1)])
    snap = {"title": doc["title"], "body": doc["body"], "at": now.isoformat()}
    if last and last["by"] == user_id and now - datetime.fromisoformat(last["at"]) < timedelta(minutes=10):
        await db.doc_revisions.update_one({"revision_id": last["revision_id"]}, {"$set": snap})
        return False
    await db.doc_revisions.insert_one({"revision_id": new_id("rev"), "doc_id": doc["doc_id"], "by": user_id, **snap})
    old = await db.doc_revisions.find({"doc_id": doc["doc_id"]}, {"_id": 0, "revision_id": 1}).sort("at", -1).skip(REVISIONS_KEPT).to_list(1000)
    if old:
        await db.doc_revisions.delete_many({"revision_id": {"$in": [r["revision_id"] for r in old]}})
    return True

async def _check_doc_place(org_id: str, project_id, parent_id, user: dict, doc_id: Optional[str] = None):
    if project_id:
        await require_project_access(org_id, project_id, user)
    if parent_id:
        parent = await db.docs.find_one({"doc_id": parent_id, "org_id": org_id}, {"_id": 0, "project_id": 1, "parent_id": 1, "kind": 1})
        if not parent or parent.get("project_id") != project_id:
            raise HTTPException(status_code=400, detail="The parent doc must be in the same project")
        if parent.get("kind") == "file":
            raise HTTPException(status_code=400, detail="A file cannot contain other items")
        cur = parent_id  # no loops: the new parent may not sit under this doc
        while cur and doc_id:
            if cur == doc_id:
                raise HTTPException(status_code=400, detail="A doc cannot be moved under itself")
            p = await db.docs.find_one({"doc_id": cur}, {"_id": 0, "parent_id": 1})
            cur = p and p.get("parent_id")

@api.get("/orgs/{org_id}/docs")
async def list_docs(org_id: str, task_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    m, allowed = await _doc_access(org_id, user)
    every = await db.docs.find({"org_id": org_id}, DOC_LIST_FIELDS).sort("title", 1).to_list(5000)
    by_id = {d["doc_id"]: d for d in every}
    docs = [d for d in every if task_id in (d.get("task_ids") or [])] if task_id else every
    return [d for d in docs if _doc_visible(d, by_id, m, allowed)]

@api.post("/orgs/{org_id}/docs")
async def create_doc(org_id: str, body: DocIn, user: dict = Depends(get_current_user)):
    await require_not_guest(org_id, user)
    await _check_doc_place(org_id, body.project_id, body.parent_id, user)
    if body.allowed_user_ids is not None:
        body.allowed_user_ids = await _clean_allowed(org_id, body.allowed_user_ids, user["user_id"])
    now = now_utc().isoformat()
    doc = {"doc_id": new_id("doc"), "org_id": org_id, **body.model_dump(), "title": body.title or "Untitled",
           "task_ids": [], "created_by": user["user_id"], "updated_by": user["user_id"], "created_at": now, "updated_at": now}
    await db.docs.insert_one(dict(doc))
    doc.pop("_id", None)
    await _save_revision(doc, user["user_id"])
    await _log_doc(org_id, doc, user["user_id"], "doc_created")
    return doc

@api.get("/orgs/{org_id}/docs/{doc_id}")
async def get_doc(org_id: str, doc_id: str, user: dict = Depends(get_current_user)):
    doc, _, _ = await _get_doc(org_id, doc_id, user)
    return doc

@api.patch("/orgs/{org_id}/docs/{doc_id}")
async def update_doc(org_id: str, doc_id: str, body: DocPatch, user: dict = Depends(get_current_user)):
    doc, _, _ = await _get_doc(org_id, doc_id, user, write=True)
    changes = body.model_dump(exclude_none=True, exclude={"base_updated_at", "restricted"})
    if body.restricted is False:
        changes["allowed_user_ids"] = None
    elif "allowed_user_ids" in changes:
        changes["allowed_user_ids"] = await _clean_allowed(org_id, changes["allowed_user_ids"], user["user_id"])
    content = {k for k in ("title", "body") if k in changes and changes[k] != doc.get(k)}
    if content and body.base_updated_at and body.base_updated_at != doc["updated_at"]:
        raise HTTPException(status_code=409, detail="This doc was changed by someone else. Reload to see their version.")
    if "title" in changes:
        changes["title"] = changes["title"] or "Untitled"
    if "project_id" in changes or "parent_id" in changes:
        pid = changes.get("project_id", doc.get("project_id")) or None
        parent = changes.get("parent_id", doc.get("parent_id")) or None
        if pid != doc.get("project_id") and "parent_id" not in changes:
            parent = None  # a moved doc leaves its old parent
        await _check_doc_place(org_id, pid, parent, user, doc_id)
        changes["project_id"], changes["parent_id"] = pid, parent
        if pid != doc.get("project_id"):  # sub-docs move along
            ids, frontier = [], [doc_id]
            while frontier:
                kids = [d["doc_id"] async for d in db.docs.find({"parent_id": {"$in": frontier}}, {"_id": 0, "doc_id": 1})]
                ids += kids
                frontier = kids
            if ids:
                await db.docs.update_many({"doc_id": {"$in": ids}}, {"$set": {"project_id": pid}})
    if "task_ids" in changes:
        wanted = list(dict.fromkeys(changes["task_ids"]))
        found = {t["task_id"] async for t in db.tasks.find({"org_id": org_id, "task_id": {"$in": wanted}}, {"_id": 0, "task_id": 1})}
        changes["task_ids"] = [t for t in wanted if t in found]
    if not changes:
        return doc
    changes.update(updated_by=user["user_id"], updated_at=now_utc().isoformat())
    await db.docs.update_one({"doc_id": doc_id}, {"$set": changes})
    doc.update(changes)
    if content and await _save_revision(doc, user["user_id"]):
        await _log_doc(org_id, doc, user["user_id"], "doc_updated")
    return doc

@api.delete("/orgs/{org_id}/docs/{doc_id}")
async def delete_doc(org_id: str, doc_id: str, user: dict = Depends(get_current_user)):
    doc, m, _ = await _get_doc(org_id, doc_id, user, write=True)
    if doc.get("kind") == "file" and doc.get("created_by") != user["user_id"] and m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only the uploader or an admin can delete this file")
    await db.docs.update_many({"parent_id": doc_id}, {"$set": {"parent_id": doc.get("parent_id")}})  # children move up
    await db.docs.delete_one({"doc_id": doc_id})
    await db.doc_revisions.delete_many({"doc_id": doc_id})
    await delete_attachments(org_id, [doc_id], "doc_id")
    await _log_doc(org_id, doc, user["user_id"], "doc_deleted")
    return {"ok": True}

@api.get("/orgs/{org_id}/docs/{doc_id}/revisions")
async def doc_revisions(org_id: str, doc_id: str, user: dict = Depends(get_current_user)):
    await _get_doc(org_id, doc_id, user, write=True)
    return await db.doc_revisions.find({"doc_id": doc_id}, {"_id": 0}).sort("at", -1).to_list(REVISIONS_KEPT)

@api.post("/orgs/{org_id}/docs/{doc_id}/restore/{revision_id}")
async def restore_doc(org_id: str, doc_id: str, revision_id: str, user: dict = Depends(get_current_user)):
    doc, _, _ = await _get_doc(org_id, doc_id, user, write=True)
    rev = await db.doc_revisions.find_one({"revision_id": revision_id, "doc_id": doc_id}, {"_id": 0})
    if not rev:
        raise HTTPException(status_code=404, detail="Revision not found")
    changes = {"title": rev["title"], "body": rev["body"], "updated_by": user["user_id"], "updated_at": now_utc().isoformat()}
    await db.docs.update_one({"doc_id": doc_id}, {"$set": changes})
    doc.update(changes)
    await db.doc_revisions.insert_one({"revision_id": new_id("rev"), "doc_id": doc_id, "by": user["user_id"],
                                       "title": doc["title"], "body": doc["body"], "at": changes["updated_at"]})
    await _log_doc(org_id, doc, user["user_id"], "doc_restored")
    return doc

# Files attached to a doc: readers of the doc can list and open them; guests cannot upload.
@api.get("/orgs/{org_id}/docs/{doc_id}/attachments")
async def list_doc_attachments(org_id: str, doc_id: str, user: dict = Depends(get_current_user)):
    await _get_doc(org_id, doc_id, user)
    return await db.attachments.find({"org_id": org_id, "doc_id": doc_id}, {"_id": 0}).sort("created_at", -1).to_list(500)

@api.post("/orgs/{org_id}/docs/{doc_id}/attachments")
async def upload_doc_attachment(org_id: str, doc_id: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    await _get_doc(org_id, doc_id, user, write=True)
    aid, size = await _store_upload(org_id, file)
    a = _attachment_meta(org_id, aid, size, file, user, doc_id=doc_id)
    await db.attachments.insert_one(dict(a))
    return a

@api.get("/orgs/{org_id}/docs/{doc_id}/attachments/{attachment_id}")
async def download_doc_attachment(org_id: str, doc_id: str, attachment_id: str, user: dict = Depends(get_current_user)):
    await _get_doc(org_id, doc_id, user)
    a = await db.attachments.find_one({"attachment_id": attachment_id, "doc_id": doc_id, "org_id": org_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Attachment not found")
    return _attachment_response(a)

@api.delete("/orgs/{org_id}/docs/{doc_id}/attachments/{attachment_id}")
async def delete_doc_attachment(org_id: str, doc_id: str, attachment_id: str, user: dict = Depends(get_current_user)):
    _, m, _ = await _get_doc(org_id, doc_id, user, write=True)
    a = await db.attachments.find_one({"attachment_id": attachment_id, "doc_id": doc_id, "org_id": org_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Attachment not found")
    if a["uploaded_by"] != user["user_id"] and m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only the uploader or an admin can delete this file")
    _attachment_path(org_id, attachment_id).unlink(missing_ok=True)
    await db.attachments.delete_one({"attachment_id": attachment_id})
    return {"ok": True}

@api.post("/orgs/{org_id}/docs/upload")
async def upload_doc_file(org_id: str, file: UploadFile = File(...), project_id: str = Form(""), parent_id: str = Form(""),
                          user: dict = Depends(get_current_user)):
    """A file of its own in the Docs tree: a docs row of kind "file" holding one attachment."""
    await require_not_guest(org_id, user)
    project_id, parent_id = project_id or None, parent_id or None
    await _check_doc_place(org_id, project_id, parent_id, user)
    if parent_id:
        parent = await db.docs.find_one({"doc_id": parent_id, "org_id": org_id}, {"_id": 0, "body": 0})
        m = await ensure_member(org_id, user["user_id"])
        if not _passes_restrictions(parent, await _ancestors(parent), m):
            raise HTTPException(status_code=404, detail="Doc not found")
    aid, size = await _store_upload(org_id, file)
    now = now_utc().isoformat()
    doc_id = new_id("doc")
    a = _attachment_meta(org_id, aid, size, file, user, doc_id=doc_id)
    doc = {"doc_id": doc_id, "org_id": org_id, "kind": "file", "title": a["filename"], "body": "",
           "project_id": project_id, "parent_id": parent_id, "template": None, "guest_visible": False,
           "allowed_user_ids": None, "task_ids": [],
           "file": {k: a[k] for k in ("attachment_id", "filename", "size", "content_type")},
           "created_by": user["user_id"], "updated_by": user["user_id"], "created_at": now, "updated_at": now}
    await db.attachments.insert_one(dict(a))
    await db.docs.insert_one(dict(doc))
    doc.pop("_id", None)
    await _log_doc(org_id, doc, user["user_id"], "doc_created")
    return doc

@api.get("/orgs/{org_id}/files")
async def list_files(org_id: str, user: dict = Depends(get_current_user)):
    """Every file the user can see: on tasks, on doc pages and uploaded into Docs."""
    m, allowed = await _doc_access(org_id, user)
    every = await db.docs.find({"org_id": org_id}, DOC_LIST_FIELDS).to_list(5000)
    by_id = {d["doc_id"]: d for d in every}
    docs = {d["doc_id"]: d for d in every if _doc_visible(d, by_id, m, allowed)}
    tq = {"org_id": org_id} if allowed is None else {"org_id": org_id} | in_projects(allowed)
    tasks = {t["task_id"]: t async for t in db.tasks.find(tq, {"_id": 0, "task_id": 1, "title": 1, "project_id": 1, "extra_project_ids": 1, "number": 1})}
    keys = {p["project_id"]: p.get("key") async for p in db.projects.find({"org_id": org_id}, {"_id": 0, "project_id": 1, "key": 1})}
    rows = []
    async for a in db.attachments.find({"org_id": org_id}, {"_id": 0}).sort("created_at", -1).limit(5000):
        if a.get("task_id") in tasks:
            t = tasks[a["task_id"]]
            key = keys.get(t["project_id"])
            src = {"type": "task", "id": t["task_id"], "title": t["title"],
                   "key": f"{key}-{t['number']}" if key and t.get("number") else None}
            pid, url = visible_project(t, allowed), f"/orgs/{org_id}/tasks/{t['task_id']}/attachments/{a['attachment_id']}"
        elif a.get("doc_id") in docs:
            d = docs[a["doc_id"]]
            path, cur = [], by_id.get(d.get("parent_id"))
            while cur and len(path) < 20:
                path.insert(0, cur.get("title") or "Untitled")
                cur = by_id.get(cur.get("parent_id"))
            src = {"type": "file" if d.get("kind") == "file" else "page", "id": d["doc_id"], "title": d.get("title"), "path": path}
            pid, url = d.get("project_id"), f"/orgs/{org_id}/docs/{d['doc_id']}/attachments/{a['attachment_id']}"
        else:
            continue
        rows.append({k: a.get(k) for k in ("attachment_id", "filename", "size", "content_type", "uploaded_by", "created_at")}
                    | {"project_id": pid, "source": src, "url": url})
        if len(rows) >= 2000:
            break
    return rows

# ----------------------
# Import tasks from Excel/CSV, Jira CSV, ClickUp CSV or a Trello JSON export
# ----------------------
IMPORT_MAX_BYTES = 10 * 1024 * 1024
IMPORT_MAX_ROWS = 2000
IMPORT_SOURCES = ("excel", "jira", "clickup", "trello")
# Field -> column names recognised in a header (lower case), in order of preference.
IMPORT_FIELDS = {
    "title": ["title", "judul", "summary", "task name", "name", "nama task"],
    "description": ["description", "deskripsi", "task content", "content"],
    "status": ["status"],
    "priority": ["priority", "prioritas"],
    "assignees": ["assignees", "assignee", "assigned to", "penanggung jawab"],
    "start_date": ["start date", "tanggal mulai", "start"],
    "due_date": ["due date", "tenggat", "due", "deadline"],
    "tags": ["tags", "labels", "label", "tag"],
    "estimate_hours": ["estimate (hours)", "estimasi (jam)", "original estimate", "time estimate", "estimate"],
    "sprint": ["sprint"],
    "type": ["issue type", "type", "tipe"],
    "parent": ["parent", "parent key", "parent id", "parent summary", "induk"],
}
IMPORT_ID_COLUMNS = ["issue key", "issue id", "task id", "key", "id"]  # matched against "parent"
TRELLO_COLUMNS = ["title", "description", "status", "assignees", "start_date", "due_date", "tags", "checklist"]
PRIORITY_WORDS = {"urgent": "urgent", "highest": "urgent", "critical": "urgent", "blocker": "urgent", "1": "urgent",
                  "high": "high", "2": "high", "tinggi": "high", "medium": "medium", "normal": "medium", "3": "medium",
                  "sedang": "medium", "low": "low", "lowest": "low", "minor": "low", "trivial": "low", "4": "low", "rendah": "low"}
STATUS_HINTS = [("done", ("done", "closed", "complete", "resolved", "selesai", "finished")),
                ("active", ("progress", "review", "doing", "testing", "qa", "dikerjakan", "active"))]

def _import_rows(raw: bytes, filename: str, source: str) -> tuple:
    """(columns, rows) from the uploaded file; rows map column -> text. Repeated columns (Jira labels) are joined."""
    name = (filename or "").lower()
    if source == "trello":
        try:
            board = json.loads(raw)
        except ValueError:
            raise HTTPException(status_code=400, detail="Not a Trello JSON export")
        if not isinstance(board, dict) or "cards" not in board:
            raise HTTPException(status_code=400, detail="Not a Trello JSON export")
        open_lists = {l["id"]: l["name"] for l in board.get("lists") or [] if not l.get("closed")}
        people = {m["id"]: m.get("fullName") or m.get("username") for m in board.get("members") or []}
        labels = {l["id"]: l.get("name") or l.get("color") for l in board.get("labels") or []}
        checklists = {c["id"]: c for c in board.get("checklists") or []}
        rows = []
        for c in board["cards"]:
            if c.get("closed") or c.get("idList") not in open_lists:
                continue
            items = [i["name"] for cid in c.get("idChecklists") or [] for i in (checklists.get(cid) or {}).get("checkItems") or []]
            rows.append({"title": c.get("name", ""), "description": c.get("desc", ""), "status": open_lists[c["idList"]],
                         "assignees": ", ".join(people[m] for m in c.get("idMembers") or [] if people.get(m)),
                         "start_date": c.get("start") or "", "due_date": c.get("due") or "",
                         "tags": ", ".join(labels[l] for l in c.get("idLabels") or [] if labels.get(l)), "checklist": items})
        return TRELLO_COLUMNS, rows
    if name.endswith((".xlsx", ".xlsm")):
        import openpyxl
        try:
            ws = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True).worksheets[0]
        except Exception:
            raise HTTPException(status_code=400, detail="Cannot read this Excel file")
        table = [list(r) for r in ws.iter_rows(values_only=True)]
    elif name.endswith((".csv", ".txt")):
        text = raw.decode("utf-8-sig", errors="replace")
        try:
            dialect = csv.Sniffer().sniff(text[:5000], delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel
        table = list(csv.reader(io.StringIO(text), dialect))
    else:
        raise HTTPException(status_code=400, detail="Upload an .xlsx, .csv or Trello .json file")
    table = [r for r in table if any(v not in (None, "") for v in r)]
    if not table:
        raise HTTPException(status_code=400, detail="The file is empty")
    header = [str(h or "").strip() for h in table[0]]
    columns = list(dict.fromkeys(h for h in header if h))
    rows = []
    for r in table[1:]:
        row = {}
        for h, v in zip(header, r):
            if not h or v in (None, ""):
                continue
            v = v if isinstance(v, (datetime, date, int, float)) else str(v).strip()
            row[h] = f"{row[h]}, {v}" if h in row and isinstance(v, str) else (row.get(h) or v)
        rows.append(row)
    return columns, rows

def _suggest_mapping(columns: list) -> dict:
    lower = {c.lower(): c for c in columns}
    return {f: next((lower[n] for n in names if n in lower), None) for f, names in IMPORT_FIELDS.items()}

def _parse_date(v) -> Optional[str]:
    if v in (None, ""):
        return None
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, (int, float)) or _re_mod.fullmatch(r"\d{5,13}(\.\d+)?", str(v)):
        n = float(v)
        if 20000 < n < 80000:  # Excel serial date
            return (date(1899, 12, 30) + timedelta(days=int(n))).isoformat()
        if n > 1e11:  # Unix time in milliseconds (ClickUp)
            return datetime.fromtimestamp(n / 1000, timezone.utc).date().isoformat()
        raise ValueError(v)
    text = _re_mod.sub(r"(\d)(st|nd|rd|th)\b", r"\1", str(v).strip())
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).date().isoformat()
    except ValueError:
        pass
    for fmt in ("%d/%b/%y %I:%M %p", "%d/%b/%y", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%Y %H:%M", "%m/%d/%Y", "%Y/%m/%d",
                "%A, %B %d %Y", "%B %d %Y", "%d %B %Y", "%d %b %Y"):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    raise ValueError(v)

def _text_to_html(text: str) -> str:
    """Plain text from another tool as paragraphs; never trusted as HTML."""
    return "".join(f"<p>{_html.escape(p).replace(chr(10), '<br>')}</p>" for p in str(text).replace("\r", "").split("\n\n") if p.strip())

def _split(v) -> list:
    return [x.strip() for x in _re_mod.split(r"[,;]", str(v or "")) if x.strip()]

def _guess_status(project: dict, value: str) -> str:
    sts = project_statuses(project)
    v = (value or "").strip().lower()
    hit = next((x for x in sts if v in (x["key"], x["label"].lower())), None)
    if hit:
        return hit["key"]
    category = next((c for c, words in STATUS_HINTS if any(w in v for w in words)), "todo")
    return pick_status(project, None, category)["key"]

async def _import_plan(org_id: str, user: dict, raw: bytes, filename: str, source: str, mapping: Optional[dict],
                       project: dict, status_map: dict) -> dict:
    """Turn the file into task documents (not yet saved), with the problems found."""
    if source not in IMPORT_SOURCES:
        raise HTTPException(status_code=400, detail="Unknown source")
    if len(raw) > IMPORT_MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is larger than 10 MB")
    columns, rows = _import_rows(raw, filename, source)
    if len(rows) > IMPORT_MAX_ROWS:
        raise HTTPException(status_code=400, detail=f"At most {IMPORT_MAX_ROWS} rows per import; this file has {len(rows)}")
    mapping = {f: c for f, c in ({f: f for f in TRELLO_COLUMNS} if source == "trello" else (mapping or _suggest_mapping(columns))).items() if c}
    if "title" not in mapping:
        raise HTTPException(status_code=400, detail="Choose the column that holds the task title")
    members = await db.memberships.find({"org_id": org_id}, {"_id": 0, "user_id": 1}).to_list(1000)
    users = await db.users.find({"user_id": {"$in": [m["user_id"] for m in members]}}, {"_id": 0, "user_id": 1, "email": 1, "name": 1}).to_list(1000)
    who = {**{(u.get("name") or "").lower(): u["user_id"] for u in users if u.get("name")}, **{u["email"].lower(): u["user_id"] for u in users}}
    sprints = {s["name"].lower(): s["sprint_id"] for s in await db.sprints.find({"project_id": project.get("project_id")}, {"_id": 0}).to_list(500)} if project.get("project_id") else {}
    unit = {"jira": 3600, "clickup": 3600000}.get(source, 1)  # Jira: seconds, ClickUp: milliseconds
    lower_cols = {c.lower(): c for c in columns}
    id_cols = [lower_cols[c] for c in IMPORT_ID_COLUMNS if c in lower_cols]
    get = lambda row, f: row.get(mapping[f]) if f in mapping else None
    tasks, skipped, warnings, statuses = [], [], [], {}
    for n, row in enumerate(rows, start=2):
        title = " ".join(str(get(row, "title") or "").split())[:300]
        if not title:
            skipped.append({"row": n, "reason": "No title"})
            continue
        try:
            start, due = _parse_date(get(row, "start_date")), _parse_date(get(row, "due_date"))
        except ValueError as e:
            skipped.append({"row": n, "reason": f"Unreadable date: {e}"})
            continue
        status_value = str(get(row, "status") or "")
        if status_value:
            statuses.setdefault(status_value, status_map.get(status_value) or _guess_status(project, status_value))
        st = pick_status(project, statuses.get(status_value), "todo")
        assignees = []
        for name in _split(get(row, "assignees")):
            if name.lower() in who:
                assignees.append(who[name.lower()])
            else:
                warnings.append(f"Row {n}: no workspace member named \"{name}\"; left unassigned")
        sprint_name = str(get(row, "sprint") or "").split(",")[-1].strip()
        if sprint_name and sprint_name.lower() not in sprints:
            warnings.append(f"Row {n}: no sprint \"{sprint_name}\" in this project; put in Backlog")
        try:
            est = round(float(get(row, "estimate_hours") or 0) / unit, 2)
        except (TypeError, ValueError):
            est = 0
        kind = str(get(row, "type") or "").lower()
        tasks.append({
            "row": n, "ids": {str(row[c]).strip().lower() for c in id_cols if row.get(c) not in (None, "")} | {title.lower()},
            "parent": str(get(row, "parent") or "").strip().lower() or None,
            "title": title, "description": _text_to_html(get(row, "description") or ""),
            "status": st["key"], "status_category": st["category"],
            "priority": PRIORITY_WORDS.get(str(get(row, "priority") or "").strip().lower(), "medium"),
            "type": next((t for t in ("bug", "story") if t in kind), "task"),
            "assignee_ids": list(dict.fromkeys(assignees)), "tags": clean_tags(_split(get(row, "tags"))),
            "sprint_id": sprints.get(sprint_name.lower()), "start_date": start, "due_date": due, "estimate_hours": max(est, 0),
            "checklist": [{"id": new_id("ci"), "text": str(t)[:500], "done": False} for t in row.get("checklist") or []][:100],
        })
    return {"columns": columns, "mapping": mapping, "tasks": tasks, "skipped": skipped, "warnings": warnings,
            "statuses": [{"value": k, "status": v} for k, v in statuses.items()], "total": len(rows)}

async def _import_target(org_id: str, user: dict, project_id: str) -> dict:
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin", "manager"):
        raise HTTPException(status_code=403, detail="Requires manager or higher role")
    if not project_id:
        return {}
    await require_project_access(org_id, project_id, user)
    return await db.projects.find_one({"project_id": project_id, "org_id": org_id}, {"_id": 0})

def _json_form(v: str) -> dict:
    try:
        out = json.loads(v or "{}")
    except ValueError:
        raise HTTPException(status_code=400, detail="Bad mapping")
    if not isinstance(out, dict):
        raise HTTPException(status_code=400, detail="Bad mapping")
    return out

@api.post("/orgs/{org_id}/import/preview")
async def import_preview(org_id: str, file: UploadFile = File(...), source: str = Form("excel"), project_id: str = Form(""),
                         mapping: str = Form(""), status_map: str = Form(""), user: dict = Depends(get_current_user)):
    """What an import would create; nothing is saved."""
    project = await _import_target(org_id, user, project_id)
    plan = await _import_plan(org_id, user, await file.read(IMPORT_MAX_BYTES + 1), file.filename, source,
                              _json_form(mapping) or None, project, _json_form(status_map))
    sample = [{k: t[k] for k in ("row", "title", "status", "priority", "assignee_ids", "tags", "start_date", "due_date", "estimate_hours")}
              for t in plan["tasks"][:20]]
    return {**{k: plan[k] for k in ("columns", "mapping", "skipped", "statuses", "total")}, "warnings": plan["warnings"][:100],
            "count": len(plan["tasks"]), "sample": sample, "fields": list(IMPORT_FIELDS),
            "project_statuses": project_statuses(project)}

@api.post("/orgs/{org_id}/import/commit")
async def import_commit(org_id: str, file: UploadFile = File(...), source: str = Form("excel"), project_id: str = Form(""),
                        new_project_name: str = Form(""), new_project_key: str = Form(""),
                        mapping: str = Form(""), status_map: str = Form(""), user: dict = Depends(get_current_user)):
    project = await _import_target(org_id, user, project_id)
    raw = await file.read(IMPORT_MAX_BYTES + 1)
    if not project_id:
        name, key = new_project_name.strip()[:100], new_project_key.strip().upper()
        if not name or not _re_mod.fullmatch(r"[A-Z][A-Z0-9]{0,9}", key):
            raise HTTPException(status_code=400, detail="Give the new project a name and a key of letters and digits (max 10)")
        project = await create_project(org_id, ProjectCreate(name=name, key=key), user)
    plan = await _import_plan(org_id, user, raw, file.filename, source, _json_form(mapping) or None, project, _json_form(status_map))
    await ensure_can_open(org_id, [project["project_id"]], [i for t in plan["tasks"] for i in t["assignee_ids"]], user)
    now = now_utc().isoformat()
    by_ref, created = {}, 0
    # Parents first, so subtasks can point at them; a subtask of a subtask becomes a top-level task.
    for t in sorted(plan["tasks"], key=lambda t: t["parent"] is not None):
        parent = by_ref.get(t["parent"]) if t["parent"] else None
        if t["parent"] and not parent:
            plan["warnings"].append(f"Row {t['row']}: parent \"{t['parent']}\" not found; imported as a task")
        doc = {
            "task_id": new_id("tsk"), "org_id": org_id, "project_id": project["project_id"],
            **{k: t[k] for k in ("title", "description", "status", "status_category", "priority", "type", "assignee_ids",
                                 "tags", "sprint_id", "start_date", "due_date", "estimate_hours", "checklist")},
            "assignee_id": t["assignee_ids"][0] if t["assignee_ids"] else None,
            "points": None, "custom_values": {}, "watcher_ids": [user["user_id"]], "logged_minutes": 0,
            "recurring_id": None, "repeat": "none", "parent_id": parent["task_id"] if parent and not parent.get("parent_id") else None,
            "created_by": user["user_id"], "created_at": now, "updated_at": now,
            "completed_at": now if t["status_category"] == "done" else None,
        }
        await insert_task(doc)
        created += 1
        for ref in t["ids"]:
            by_ref.setdefault(ref, doc)
    await db.task_activity.insert_one({
        "activity_id": new_id("act"), "org_id": org_id, "task_id": None, "project_id": project["project_id"],
        "user_id": user["user_id"], "action": "imported", "text": f"{created}", "source": source, "created_at": now})
    return {"created": created, "skipped": plan["skipped"], "warnings": plan["warnings"][:200], "project_id": project["project_id"]}

@api.get("/orgs/{org_id}/import/template")
async def import_template(org_id: str, user: dict = Depends(get_current_user)):
    """An empty Excel sheet with the columns the importer recognises and one example row."""
    await require_not_guest(org_id, user)
    import openpyxl
    from openpyxl.styles import Font
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Tasks"
    head = ["Title", "Description", "Status", "Priority", "Assignees", "Start date", "Due date", "Tags", "Estimate (hours)", "Sprint", "Parent"]
    ws.append(head)
    ws.append(["Desain halaman login", "Form email dan password", "To Do", "High", "nama@perusahaan.com", "2026-12-15", "2026-12-20",
               "design, web", 4, "", ""])
    for c in ws[1]:
        c.font = Font(name="Arial", bold=True)
    for c in ws[2]:
        c.font = Font(name="Arial")
    for col, w in zip("ABCDEFGHIJK", (32, 40, 14, 10, 28, 12, 12, 18, 16, 14, 28)):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"
    help_ = wb.create_sheet("Petunjuk")
    for line in [
        "Isi satu task per baris di sheet Tasks, mulai baris 2. Hapus baris contoh sebelum import.",
        "Title wajib. Kolom lain boleh kosong.",
        "Status: nama status project (mis. To Do, In Progress, Done).",
        "Priority: Low, Medium, High atau Urgent.",
        "Assignees: email atau nama anggota workspace, pisahkan dengan koma.",
        "Tanggal: YYYY-MM-DD atau DD/MM/YYYY.",
        "Tags: pisahkan dengan koma.",
        "Sprint: nama sprint yang sudah ada di project; kosong = Backlog.",
        "Parent: judul task induk di file ini, untuk membuat subtask.",
    ]:
        help_.append([line])
    help_.column_dimensions["A"].width = 90
    for r in help_.iter_rows():
        r[0].font = Font(name="Arial")
    buf = io.BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="SprintHub-Import-Template.xlsx"'})

# ----------------------
# Saved views of the Tasks page: private to their owner, or shared with the workspace
# ----------------------
class SavedViewIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(..., min_length=1, max_length=80)
    shared: bool = False
    state: dict = {}  # view, filters and grouping, as the Tasks page keeps them

class SavedViewPatch(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: Optional[str] = Field(None, min_length=1, max_length=80)
    shared: Optional[bool] = None
    state: Optional[dict] = None

def _clean_view_state(state: dict) -> dict:
    keys = ("view", "groupBy", "projectFilter", "statusFilter", "sprintFilter", "assignee", "tagFilter", "tagMode", "query")
    out = {k: state[k] for k in keys if k in state}
    if len(str(out)) > 4000:
        raise HTTPException(status_code=400, detail="View is too large")
    return out

async def _own_view(org_id: str, view_id: str, user: dict) -> dict:
    v = await db.saved_views.find_one({"view_id": view_id, "org_id": org_id}, {"_id": 0})
    if not v or (v["owner_id"] != user["user_id"] and not v.get("shared")):
        raise HTTPException(status_code=404, detail="View not found")
    if v["owner_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only its owner can change this view")
    return v

@api.get("/orgs/{org_id}/views")
async def list_views(org_id: str, user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    q = {"org_id": org_id, "$or": [{"owner_id": user["user_id"]}, {"shared": True}]}
    return await db.saved_views.find(q, {"_id": 0}).sort("name", 1).to_list(500)

@api.post("/orgs/{org_id}/views")
async def create_view(org_id: str, body: SavedViewIn, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    if body.shared and m["role"] == "guest":
        raise HTTPException(status_code=403, detail="Guests cannot share views")
    doc = {"view_id": new_id("view"), "org_id": org_id, "owner_id": user["user_id"], "owner_name": user.get("name") or user.get("email"),
           "name": body.name, "shared": body.shared, "state": _clean_view_state(body.state), "created_at": now_utc().isoformat()}
    await db.saved_views.insert_one(dict(doc))
    return doc

@api.patch("/orgs/{org_id}/views/{view_id}")
async def update_view(org_id: str, view_id: str, body: SavedViewPatch, user: dict = Depends(get_current_user)):
    m = await ensure_member(org_id, user["user_id"])
    await _own_view(org_id, view_id, user)
    changes = body.model_dump(exclude_none=True)
    if changes.get("shared") and m["role"] == "guest":
        raise HTTPException(status_code=403, detail="Guests cannot share views")
    if "state" in changes:
        changes["state"] = _clean_view_state(changes["state"])
    if changes:
        await db.saved_views.update_one({"view_id": view_id}, {"$set": changes})
    return await db.saved_views.find_one({"view_id": view_id}, {"_id": 0})

@api.delete("/orgs/{org_id}/views/{view_id}")
async def delete_view(org_id: str, view_id: str, user: dict = Depends(get_current_user)):
    await ensure_member(org_id, user["user_id"])
    await _own_view(org_id, view_id, user)
    await db.saved_views.delete_one({"view_id": view_id})
    return {"ok": True}

@api.get("/orgs/{org_id}/my-comments")
async def my_assigned_comments(org_id: str, user: dict = Depends(get_current_user)):
    """Open comments assigned to the current user, with their task, for My Work."""
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    comments = await db.comments.find({"org_id": org_id, "assignee_id": user["user_id"], "resolved": {"$ne": True}},
                                      {"_id": 0}).sort("created_at", -1).to_list(200)
    tq = {"org_id": org_id, "task_id": {"$in": list({c["task_id"] for c in comments})}}
    if allowed is not None:
        tq |= in_projects(allowed)
    tasks = {t["task_id"]: t async for t in db.tasks.find(tq, {"_id": 0, "task_id": 1, "title": 1, "project_id": 1, "extra_project_ids": 1})}
    authors = {u["user_id"]: u async for u in db.users.find({"user_id": {"$in": list({c["author_id"] for c in comments})}}, {"_id": 0, "user_id": 1, "name": 1, "email": 1})}
    out = []
    for c in comments:
        if c["task_id"] in tasks:
            a = authors.get(c["author_id"], {})
            out.append({**c, "task_title": tasks[c["task_id"]]["title"], "project_id": visible_project(tasks[c["task_id"]], allowed),
                        "author_name": a.get("name") or a.get("email")})
    return out

@api.get("/orgs/{org_id}/tasks/{task_id}/comments")
async def list_comments(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_task_access(org_id, task_id, user)
    comments = await db.comments.find({"org_id": org_id, "task_id": task_id}, {"_id": 0}).sort("created_at", 1).to_list(500)
    author_ids = list({c["author_id"] for c in comments})
    authors = await db.users.find({"user_id": {"$in": author_ids}}, {"_id": 0, "password_hash": 0}).to_list(500)
    amap = {u["user_id"]: u for u in authors}
    for c in comments:
        a = amap.get(c["author_id"], {})
        c["author_name"] = a.get("name") or a.get("email")
        c["author_email"] = a.get("email")
        c["author_picture"] = a.get("picture")
    return comments

@api.post("/orgs/{org_id}/tasks/{task_id}/comments")
async def create_comment(org_id: str, task_id: str, body: CommentCreate, user: dict = Depends(get_current_user)):
    task = await require_task_access(org_id, task_id, user)
    if not body.body.strip():
        raise HTTPException(status_code=422, detail="Comment cannot be empty")
    members = await org_member_ids(org_id)
    parent = None
    if body.parent_id:
        parent = await db.comments.find_one({"comment_id": body.parent_id, "task_id": task_id, "org_id": org_id}, {"_id": 0})
        if not parent:
            raise HTTPException(status_code=404, detail="Comment not found")
        if parent.get("parent_id"):  # replies stay one level deep
            body.parent_id = parent["parent_id"]
    if body.assignee_id and body.assignee_id not in members:
        raise HTTPException(status_code=400, detail="Assignee is not a workspace member")
    if body.assignee_id:
        await ensure_can_open(org_id, task_projects(task), [body.assignee_id], user)
    mentions = list({m.lower() for m in MENTION_RE.findall(body.body)})
    mentioned_users = []
    if mentions:
        found = await db.users.find({"email": {"$in": mentions}}, {"_id": 0, "password_hash": 0}).to_list(100)
        mentioned_users = [u["user_id"] for u in found]
    doc = {
        "comment_id": new_id("cmt"), "org_id": org_id, "task_id": task_id,
        "author_id": user["user_id"], "body": body.body,
        "mentions": mentioned_users, "mentions_emails": mentions,
        "parent_id": body.parent_id, "assignee_id": body.assignee_id, "resolved": False,
        "reactions": {}, "edited_at": None,
        "created_at": now_utc().isoformat(),
    }
    await db.comments.insert_one(dict(doc))
    doc.pop("_id", None)
    # Commenting follows the task; watchers, assignees, mentioned members and the
    # author of the comment replied to are told.
    await db.tasks.update_one({"task_id": task_id}, {"$addToSet": {"watcher_ids": user["user_id"]}})
    extra = [u for u in mentioned_users if u in members] + ([parent["author_id"]] if parent else [])
    await notify(org_id, task, user["user_id"], {"action": "replied" if parent else "commented", "text": body.body[:140],
                                                 "mentions": [u for u in mentioned_users if u in members]}, tuple(extra))
    if body.assignee_id and body.assignee_id != user["user_id"]:
        await notify(org_id, {"task_id": task_id, "title": task["title"], "project_id": task["project_id"],
                              "extra_project_ids": task.get("extra_project_ids")}, user["user_id"],
                     {"action": "comment_assigned", "text": body.body[:140]}, (body.assignee_id,))
    doc["author_name"] = user.get("name") or user.get("email")
    doc["author_email"] = user.get("email")
    doc["author_picture"] = user.get("picture")
    return doc

async def _get_comment(org_id: str, task_id: str, comment_id: str, user: dict):
    await require_task_access(org_id, task_id, user)
    c = await db.comments.find_one({"comment_id": comment_id, "task_id": task_id, "org_id": org_id}, {"_id": 0})
    if not c:
        raise HTTPException(status_code=404, detail="Comment not found")
    return c

@api.patch("/orgs/{org_id}/tasks/{task_id}/comments/{comment_id}")
async def update_comment(org_id: str, task_id: str, comment_id: str, body: CommentUpdate, user: dict = Depends(get_current_user)):
    c = await _get_comment(org_id, task_id, comment_id, user)
    m = await ensure_member(org_id, user["user_id"])
    updates = {}
    if body.body is not None:
        if c["author_id"] != user["user_id"]:
            raise HTTPException(status_code=403, detail="Only the author can edit a comment")
        if not body.body.strip():
            raise HTTPException(status_code=422, detail="Comment cannot be empty")
        updates.update(body=body.body, edited_at=now_utc().isoformat())
    if body.resolved is not None:
        if user["user_id"] not in (c["author_id"], c.get("assignee_id")) and m["role"] not in ("owner", "admin"):
            raise HTTPException(status_code=403, detail="Only the author or the assignee can resolve this comment")
        updates["resolved"] = body.resolved
    if updates:
        await db.comments.update_one({"comment_id": comment_id}, {"$set": updates})
    return await db.comments.find_one({"comment_id": comment_id}, {"_id": 0})

@api.delete("/orgs/{org_id}/tasks/{task_id}/comments/{comment_id}")
async def delete_comment(org_id: str, task_id: str, comment_id: str, user: dict = Depends(get_current_user)):
    c = await _get_comment(org_id, task_id, comment_id, user)
    m = await ensure_member(org_id, user["user_id"])
    if c["author_id"] != user["user_id"] and m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only the author or an admin can delete a comment")
    await db.comments.delete_many({"org_id": org_id, "$or": [{"comment_id": comment_id}, {"parent_id": comment_id}]})
    return {"ok": True}

@api.post("/orgs/{org_id}/tasks/{task_id}/comments/{comment_id}/reactions")
async def toggle_reaction(org_id: str, task_id: str, comment_id: str, body: ReactionToggle, user: dict = Depends(get_current_user)):
    c = await _get_comment(org_id, task_id, comment_id, user)
    who = (c.get("reactions") or {}).get(body.emoji) or []
    op = "$pull" if user["user_id"] in who else "$addToSet"
    await db.comments.update_one({"comment_id": comment_id}, {op: {f"reactions.{body.emoji}": user["user_id"]}})
    return await db.comments.find_one({"comment_id": comment_id}, {"_id": 0})


# ----------------------
# Analytics
# ----------------------
# Leaderboard: points per person for a period, from completed tasks, due dates and logged time.
LEADERBOARD_RULES = {
    "priority_points": {"low": 1, "medium": 2, "high": 3, "urgent": 5},
    "on_time_bonus": 1,
    "points_per_hour": 1,
    "badges": {
        "on_time": {"label": "On time", "rule": "At least 5 completed tasks with a due date, 90% or more done on time", "min_with_due": 5, "min_rate": 0.9},
        "finisher": {"label": "Finisher", "rule": "At least 10 tasks completed", "min_completed": 10},
        "consistent": {"label": "Consistent", "rule": "Time logged on at least 5 different days", "min_days": 5},
        "high_priority": {"label": "High priority", "rule": "At least 3 High or Urgent tasks completed", "min_high": 3},
    },
}

@api.get("/orgs/{org_id}/leaderboard")
async def leaderboard(org_id: str, user: dict = Depends(get_current_user),
                      start: Optional[str] = None, end: Optional[str] = None, project_id: Optional[str] = None):
    m = await require_not_guest(org_id, user)
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    if project_id and allowed is not None and project_id not in allowed:
        raise HTTPException(status_code=403, detail="No access to this project")
    try:
        end_date = datetime.fromisoformat(end).date() if end else local_today()
        start_date = datetime.fromisoformat(start).date() if start else end_date - timedelta(days=29)
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid date format, use YYYY-MM-DD")
    if start_date > end_date:
        start_date, end_date = end_date, start_date
    if (end_date - start_date).days > 366:
        start_date = end_date - timedelta(days=366)
    start_iso, end_iso = start_date.isoformat(), end_date.isoformat()

    tq = {"org_id": org_id}
    if project_id:
        tq |= in_projects([project_id])
    elif allowed is not None:
        tq |= in_projects(allowed)
    tasks = await db.tasks.find(tq, {"_id": 0, "task_id": 1, "assignee_ids": 1, "assignee_id": 1, "priority": 1,
                                     "due_date": 1, "completed_at": 1, "status": 1, "status_category": 1}).to_list(20000)
    eq = {"org_id": org_id, "date": {"$gte": start_iso, "$lte": end_iso}}
    if project_id or allowed is not None:
        eq["task_id"] = {"$in": [t["task_id"] for t in tasks]}
    entries = await db.time_entries.find(eq, {"_id": 0, "user_id": 1, "minutes": 1, "date": 1}).to_list(50000)

    memberships = await db.memberships.find({"org_id": org_id, "role": {"$ne": "guest"}}, {"_id": 0}).to_list(1000)
    users = {u["user_id"]: u for u in await db.users.find({"user_id": {"$in": [x["user_id"] for x in memberships]}},
                                                          {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1}).to_list(1000)}
    R, B = LEADERBOARD_RULES, LEADERBOARD_RULES["badges"]
    stats = {x["user_id"]: {"task_points": 0, "completed": 0, "with_due": 0, "on_time": 0, "high": 0, "minutes": 0, "days": set()}
             for x in memberships}
    for t in tasks:
        done_on = local_day(t.get("completed_at"))
        if not is_done(t) or not (start_iso <= done_on <= end_iso):
            continue
        for uid in task_assignees(t):
            st = stats.get(uid)
            if st is None:
                continue
            st["completed"] += 1
            st["task_points"] += R["priority_points"].get(t.get("priority"), 2)
            st["high"] += t.get("priority") in ("high", "urgent")
            if t.get("due_date"):
                st["with_due"] += 1
                st["on_time"] += done_on <= t["due_date"][:10]
    for e in entries:
        st = stats.get(e.get("user_id"))
        if st is not None:
            st["minutes"] += e.get("minutes") or 0
            st["days"].add(e.get("date"))

    rows = []
    for x in memberships:
        uid, st, u = x["user_id"], stats[x["user_id"]], users.get(x["user_id"], {})
        hours_points = st["minutes"] // 60 * R["points_per_hour"]
        bonus = st["on_time"] * R["on_time_bonus"]
        badges = [k for k, ok in (
            ("on_time", st["with_due"] >= B["on_time"]["min_with_due"] and st["on_time"] >= B["on_time"]["min_rate"] * st["with_due"]),
            ("finisher", st["completed"] >= B["finisher"]["min_completed"]),
            ("consistent", len(st["days"]) >= B["consistent"]["min_days"]),
            ("high_priority", st["high"] >= B["high_priority"]["min_high"]),
        ) if ok]
        rows.append({"user_id": uid, "name": u.get("name") or u.get("email"), "picture": u.get("picture"), "role": x["role"],
                     "points": st["task_points"] + bonus + hours_points,
                     "breakdown": {"tasks": st["task_points"], "on_time": bonus, "hours": hours_points},
                     "completed": st["completed"], "on_time_count": st["on_time"], "with_due": st["with_due"],
                     "minutes": st["minutes"], "badges": badges})
    rows.sort(key=lambda r: (-r["points"], -r["completed"], (r["name"] or "").lower()))
    for i, r in enumerate(rows):
        r["rank"] = i + 1 if i == 0 or r["points"] != rows[i - 1]["points"] else rows[i - 1]["rank"]
    return {"start": start_iso, "end": end_iso, "rows": rows, "rules": R}

@api.get("/orgs/{org_id}/analytics")
async def analytics(org_id: str, user: dict = Depends(get_current_user),
                    start: Optional[str] = None, end: Optional[str] = None, project_id: Optional[str] = None):
    m = await ensure_member(org_id, user["user_id"])
    allowed = await _get_accessible_project_ids(org_id, user["user_id"], m["role"])
    if project_id and allowed is not None and project_id not in allowed:
        raise HTTPException(status_code=403, detail="No access to this project")
    tq = {"org_id": org_id}
    if project_id:
        tq |= in_projects([project_id])
    elif allowed is not None:
        tq |= in_projects(allowed)
    tasks = await db.tasks.find(tq, {"_id": 0}).to_list(5000)
    accessible_task_ids = [t["task_id"] for t in tasks]
    eq = {"org_id": org_id}
    if allowed is not None or project_id:
        eq["task_id"] = {"$in": accessible_task_ids}
    entries = await db.time_entries.find(eq, {"_id": 0}).to_list(5000)

    today = local_today()
    period_mode = bool(start and end)
    if period_mode:
        try:
            start_date = datetime.fromisoformat(start).date()
            end_date = datetime.fromisoformat(end).date()
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid date format, use YYYY-MM-DD")
        if start_date > end_date:
            start_date, end_date = end_date, start_date
        if (end_date - start_date).days > 366:
            start_date = end_date - timedelta(days=366)
        start_iso, end_iso = start_date.isoformat(), end_date.isoformat()
        num_days = (end_date - start_date).days + 1
        date_list = [(start_date + timedelta(days=i)).isoformat() for i in range(num_days)]
        # Every task that existed by the end of the period, so a period ending today
        # matches the Dashboard total and completed count.
        period_tasks = [t for t in tasks if local_day(t.get("created_at")) <= end_iso]
        scoped_entries = [e for e in entries if start_iso <= (e.get("date") or "") <= end_iso]
        completed_tasks = sum(1 for t in period_tasks
                              if is_done(t) and local_day(t.get("completed_at")) <= end_iso)
        estimate_source = period_tasks
    else:
        date_list = [(today - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
        period_tasks = tasks
        scoped_entries = entries
        completed_tasks = sum(1 for t in tasks if is_done(t))
        estimate_source = tasks

    # Counts per status key, with each status's label, color and category for display.
    projects_by_id = {p["project_id"]: p async for p in db.projects.find({"org_id": org_id}, {"_id": 0})}
    status_meta = {x["key"]: x for x in DEFAULT_STATUSES}
    for p in projects_by_id.values():
        for x in project_statuses(p):
            status_meta.setdefault(x["key"], x)
    by_status = {k: 0 for k in ("todo", "in_progress", "review", "done")}
    for t in period_tasks:
        s = t.get("status", "todo")
        by_status[s] = by_status.get(s, 0) + 1

    done_days = [local_day(t.get("completed_at")) for t in tasks]
    completed_series = [{"date": d, "completed": done_days.count(d)} for d in date_list]
    time_series = []
    for d in date_list:
        mins = sum(e["minutes"] for e in scoped_entries if e.get("date") == d)
        time_series.append({"date": d, "minutes": mins})

    total_estimate = sum(t.get("estimate_hours", 0) * 60 for t in estimate_source)
    total_logged = sum(e["minutes"] for e in scoped_entries)
    total_tasks = len(period_tasks)
    # Open tasks past their due date, as of the period end (or today, if that is earlier).
    as_of = min(date_list[-1], local_today().isoformat())
    overdue = sum(1 for t in period_tasks if t.get("due_date") and t["due_date"] < as_of
                  and not (is_done(t) and local_day(t.get("completed_at")) <= as_of))
    return {
        "overdue_tasks": overdue,
        "by_status": by_status,
        "statuses": {k: status_meta.get(k, {"key": k, "label": k, "color": "#94A3B8", "category": "todo"}) for k in by_status},
        "total_tasks": total_tasks,
        "completed_tasks": completed_tasks,
        "completion_rate": (completed_tasks / total_tasks * 100) if total_tasks else 0,
        "total_logged_minutes": total_logged,
        "total_estimate_minutes": total_estimate,
        "completed_series": completed_series,
        "time_series": time_series,
    }


# ----------------------
# Email (Resend via Emergent proxy)
# ----------------------
from html import escape as _esc
from html.parser import HTMLParser as _HTMLParser
from urllib.parse import urlparse as _urlparse
import ipaddress as _ipaddr

EMAIL_BASE_URL = "https://integrations.emergentagent.com"
EMAIL_KEY = os.environ.get("EMERGENT_EMAIL_KEY")
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "SprintHub")

# Real SMTP (e.g. Brevo: smtp-relay.brevo.com:587). Takes precedence over the
# Emergent proxy above when SMTP_HOST is set. No creds = plain send (MailHog dev).
SMTP_HOST = os.environ.get("SMTP_HOST")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER = os.environ.get("SMTP_USER")
SMTP_PASS = os.environ.get("SMTP_PASS")
EMAIL_FROM = os.environ.get("EMAIL_FROM") or SMTP_USER or "no-reply@localhost"
APP_BASE_URL = os.environ.get("APP_BASE_URL", "").rstrip("/")

_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password",
             "cvv", "send us your password", "enter your password below",
             "confirm your card number", "your full card number", "seed phrase",
             "recovery phrase", "verify your card", "social security number",
             "confirm your bank details")
_HOSTISH = _re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", _re.I)

def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        _ipaddr.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)

def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)

class _EmailScan(_HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []
    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []
    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)
    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []

def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan(); scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks the recipient for credentials: {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must be absolute https: {url!r} (G3)")
        host = _urlparse(low).hostname or ""
        if not _host_ok(host) or _urlparse(low).username is not None:
            raise ValueError(f"Shortened, numeric-host or credential-bearing URL: {url!r} (G3)")
    for href, text in scan.anchors:
        real = _urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} != real link host {real!r} (G3)")

def _smtp_send_blocking(msg: EmailMessage) -> None:
    # ponytail: one blocking SMTP connection per send, off-loop via to_thread —
    # fine at invite/digest volume. Swap to a queue/aiosmtplib if throughput matters.
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=30) as s:
        if SMTP_USER and SMTP_PASS:
            s.starttls()
            s.login(SMTP_USER, SMTP_PASS)
        s.send_message(msg)

async def send_email(*, to: str, subject: str, html: str) -> Optional[str]:
    try:
        _assert_safe_email(subject, html)
    except ValueError as e:
        logger.error(f"send_email blocked by content scan: {e}")
        return None
    if SMTP_HOST:
        msg = EmailMessage()
        msg["From"] = f"{EMAIL_FROM_NAME} <{EMAIL_FROM}>"
        msg["To"] = to
        msg["Subject"] = subject
        msg["Message-ID"] = make_msgid(domain=EMAIL_FROM.split("@")[-1])
        msg.set_content(f"{subject}\n\nThis email requires an HTML-capable client.")
        msg.add_alternative(html, subtype="html")
        try:
            await asyncio.to_thread(_smtp_send_blocking, msg)
            return msg["Message-ID"]
        except Exception as e:
            logger.error(f"SMTP send failed: {e}")
            return None
    if not EMAIL_KEY:
        logger.warning("No SMTP_HOST or EMERGENT_EMAIL_KEY configured; skipping email send")
        return None
    payload = {"to": [to], "subject": subject, "html": html, "from_name": EMAIL_FROM_NAME}
    try:
        async with httpx.AsyncClient(timeout=30) as hc:
            r = await hc.post(f"{EMAIL_BASE_URL}/api/v1/email/send",
                              headers={"X-Email-Key": EMAIL_KEY}, json=payload)
        r.raise_for_status()
        return r.json().get("id")
    except Exception as e:
        logger.error(f"send_email failed: {e}")
        return None


def _email_button(link: str, label: str) -> str:
    # _assert_safe_email requires absolute https links: omit the button otherwise
    if not link.startswith("https://"):
        return ""
    return (f'<p style="text-align:center;margin:28px 0"><a href="{_esc(link)}" '
            f'style="background:#4F46E5;color:#ffffff;text-decoration:none;padding:12px 28px;'
            f'border-radius:8px;font-size:15px;font-weight:600;display:inline-block">{label}</a></p>')

def _email_layout(heading: str, body_line: str, button: str) -> str:
    html = f"""
<table role="presentation" width="100%" style="background:#F8FAFC;padding:32px 0;font-family:Arial,sans-serif">
  <tr><td align="center">
    <table role="presentation" width="600" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 8px 30px rgba(15,23,42,0.06)">
      <tr><td style="padding:28px 32px;background:#4F46E5;color:#fff">
        <div style="font-size:12px;letter-spacing:0.2em;text-transform:uppercase;opacity:0.8">{_esc(EMAIL_FROM_NAME)}</div>
        <div style="font-size:24px;font-weight:600;margin-top:6px">{_esc(heading)}</div>
      </td></tr>
      <tr><td style="padding:24px 32px">
        {body_line}
        {button}
        <p style="font-size:12px;color:#94A3B8;margin-top:28px">Sent by {_esc(EMAIL_FROM_NAME)}. We never ask for your password by email.</p>
      </td></tr>
    </table>
  </td></tr>
</table>
"""
    return html

def _reset_email(*, name: str, token: str) -> tuple:
    """(subject, html) for a password reset link."""
    subject = f"Reset your {EMAIL_FROM_NAME} password"
    body_line = (f'<p style="color:#0F172A;font-size:15px">Hi {_esc(name or "there")}, '
                 f'someone asked to reset the password of your {_esc(EMAIL_FROM_NAME)} account. '
                 f'Use the button below to choose a new one. The link works once and expires in 1 hour.</p>'
                 f'<p style="color:#475569;font-size:13px">If you did not ask for this, ignore this email; your password stays the same.</p>')
    return subject, _email_layout(EMAIL_FROM_NAME, body_line, _email_button(f"{APP_BASE_URL}/reset-password/{token}", "Choose a new password"))

def _timer_reminder_email(*, name: str, sender: str, title: str, timer: dict) -> tuple:
    """(subject, html) asking someone whether their running timer is still right."""
    title = " ".join(title.split())  # a line break is not allowed in the subject
    started = parse_utc(timer["started_at"]).astimezone(APP_TZ)
    body_line = (f'<p style="color:#0F172A;font-size:15px">Hi {_esc(name or "there")}, <strong>{_esc(sender)}</strong> asked if you are still working on '
                 f'<strong>{_esc(title)}</strong>. Your timer has been running since {started:%H:%M} and stops on its own at {started + TIMER_MAX:%H:%M}.</p>'
                 f'<p style="color:#475569;font-size:13px">If you already stopped, open {_esc(EMAIL_FROM_NAME)} and choose “I stopped earlier…” '
                 f'under the timer, so only the time you worked is saved.</p>')
    return f"Are you still working on {title}?", _email_layout("Timer check", body_line, _email_button(f"{APP_BASE_URL}/tasks/{timer['task_id']}", "Open the task"))

def _invite_email(*, name: str, inviter_name: str, org_name: str, token: Optional[str] = None) -> tuple:
    """Build (subject, html) for member-invite / added-to-org emails.
    token set => password-setup invite; None => plain notification."""
    subject = f"{inviter_name} added you to {org_name} on {EMAIL_FROM_NAME}"
    link = f"{APP_BASE_URL}/accept-invite/{token}" if token else APP_BASE_URL
    button = _email_button(link, "Set password &amp; join" if token else f"Open {_esc(EMAIL_FROM_NAME)}")
    if token:
        body_line = (f'<p style="color:#0F172A;font-size:15px">Hi {_esc(name or "there")}, '
                     f'<strong>{_esc(inviter_name)}</strong> invited you to <strong>{_esc(org_name)}</strong>. '
                     f'Set your password to get started — the link expires in 7 days.</p>')
    else:
        body_line = (f'<p style="color:#0F172A;font-size:15px">Hi {_esc(name or "there")}, '
                     f'<strong>{_esc(inviter_name)}</strong> added you to <strong>{_esc(org_name)}</strong>.</p>')
    return subject, _email_layout(org_name, body_line, button)


# ----------------------
# Weekly Digest (Cron)
# ----------------------
async def _build_and_send_digest():
    """Build the weekly digest for each admin/owner (last 7 days hours + overdue tasks)."""
    today = now_utc().date()
    week_start = (today - timedelta(days=7)).isoformat()
    # Find all owners/admins across all orgs
    memberships = await db.memberships.find({"role": {"$in": ["owner", "admin"]}}, {"_id": 0}).to_list(2000)
    for m in memberships:
        org = await db.organizations.find_one({"org_id": m["org_id"]}, {"_id": 0})
        u = await db.users.find_one({"user_id": m["user_id"]}, {"_id": 0, "password_hash": 0})
        if not u or not u.get("email") or not org:
            continue
        # Aggregate hours by member for this org
        entries = await db.time_entries.find(
            {"org_id": m["org_id"], "date": {"$gte": week_start}}, {"_id": 0}
        ).to_list(5000)
        by_user = {}
        for e in entries:
            by_user[e["user_id"]] = by_user.get(e["user_id"], 0) + e["minutes"]
        user_ids = list(by_user.keys())
        users = await db.users.find({"user_id": {"$in": user_ids}}, {"_id": 0, "password_hash": 0}).to_list(500) if user_ids else []
        umap = {x["user_id"]: x for x in users}
        # Overdue tasks
        overdue = await db.tasks.find({
            "org_id": m["org_id"],
            "status": {"$ne": "done"}, "status_category": {"$ne": "done"},
            "due_date": {"$lt": today.isoformat()},
        }, {"_id": 0}).to_list(1000)

        rows = "".join(
            f'<tr><td style="padding:6px 12px;border-top:1px solid #E2E8F0">{_esc(umap.get(uid,{}).get("name") or umap.get(uid,{}).get("email") or "Unknown")}</td>'
            f'<td style="padding:6px 12px;border-top:1px solid #E2E8F0;text-align:right;font-family:monospace">{mins//60}h {mins%60}m</td></tr>'
            for uid, mins in sorted(by_user.items(), key=lambda x: -x[1])
        ) or '<tr><td colspan="2" style="padding:12px;color:#94A3B8">No time logged this week.</td></tr>'

        overdue_html = "".join(
            f'<li style="padding:4px 0"><strong>{_esc(t["title"])}</strong> '
            f'<span style="color:#94A3B8">— due {_esc(t.get("due_date") or "")}</span></li>'
            for t in overdue[:10]
        ) or '<li style="color:#94A3B8">No overdue tasks. Nice work.</li>'

        subject = f"Weekly digest — {org['name']}"
        html = f"""
<table role="presentation" width="100%" style="background:#F8FAFC;padding:32px 0;font-family:Arial,sans-serif">
  <tr><td align="center">
    <table role="presentation" width="600" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 8px 30px rgba(15,23,42,0.06)">
      <tr><td style="padding:28px 32px;background:#4F46E5;color:#fff">
        <div style="font-size:12px;letter-spacing:0.2em;text-transform:uppercase;opacity:0.8">Weekly Digest</div>
        <div style="font-size:24px;font-weight:600;margin-top:6px">{_esc(org['name'])}</div>
      </td></tr>
      <tr><td style="padding:24px 32px">
        <p style="color:#0F172A;font-size:15px">Hi {_esc(u.get('name') or u.get('email'))}, here is your team snapshot for the last 7 days.</p>
        <h3 style="color:#0F172A;font-size:16px;margin-top:24px;margin-bottom:8px">Hours logged</h3>
        <table role="presentation" width="100%" style="border-collapse:collapse;font-size:14px;color:#334155">{rows}</table>
        <h3 style="color:#0F172A;font-size:16px;margin-top:24px;margin-bottom:8px">Overdue tasks ({len(overdue)})</h3>
        <ul style="color:#334155;font-size:14px;padding-left:20px;margin:0">{overdue_html}</ul>
        <p style="font-size:12px;color:#94A3B8;margin-top:28px">Sent by {_esc(EMAIL_FROM_NAME)}. You are receiving this because you are an admin of {_esc(org['name'])}. We never ask for your password by email.</p>
      </td></tr>
    </table>
  </td></tr>
</table>
"""
        await send_email(to=u["email"], subject=subject, html=html)


@app.post("/api/cron/weekly-digest")
async def cron_weekly_digest(request: Request):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    auth = request.headers.get("Authorization", "")
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    if not secret or not auth.startswith("Bearer ") or auth[7:] != secret:
        raise HTTPException(status_code=401, detail="Unauthorized")
    run_id = request.headers.get("X-Webhook-Id") or f"local-{now_utc().timestamp()}"
    dup = await db.cron_runs.find_one({"run_id": run_id})
    if dup:
        return {"ok": True, "duplicate": True}
    await db.cron_runs.insert_one({"run_id": run_id, "at": now_utc().isoformat(), "name": "weekly-digest"})
    import asyncio as _asyncio
    _asyncio.create_task(_build_and_send_digest())
    return {"ok": True, "queued": True}


def _advance_date(d: date, freq: str) -> date:
    if freq == "weekly":
        return d + timedelta(days=7)
    if freq == "monthly":
        y = d.year + (1 if d.month == 12 else 0)
        mo = 1 if d.month == 12 else d.month + 1
        last = _calendar.monthrange(y, mo)[1]
        return date(y, mo, min(d.day, last))
    return d + timedelta(days=1)


# A new occurrence copies the latest task of its series, so edits to that
# task (assignees, tags, checklist, ...) carry over to the next one.
async def _spawn_recurring():
    today = local_today()
    templates = await db.recurring_tasks.find({"active": True}).to_list(1000)
    for tpl in templates:
        try:
            next_start = date.fromisoformat(tpl["next_start"])
        except (ValueError, KeyError):
            continue
        if next_start > today:
            continue
        latest = await db.tasks.find_one({"recurring_id": tpl["recurring_id"], "org_id": tpl["org_id"]}, {"_id": 0},
                                         sort=[("start_date", -1), ("created_at", -1)])
        src = latest or tpl  # the series' tasks were all deleted: fall back to the schedule
        project = await db.projects.find_one({"project_id": src["project_id"]}, {"_id": 0})
        if not project:
            continue
        first = pick_status(project, None, "todo")
        assignee_ids = src.get("assignee_ids") or ([src["assignee_id"]] if src.get("assignee_id") else [])
        guard = 0
        while next_start <= today and guard < 366:
            guard += 1
            task_doc = {
                "task_id": new_id("tsk"), "org_id": tpl["org_id"],
                "project_id": src["project_id"], "extra_project_ids": src.get("extra_project_ids") or [], "title": src["title"],
                "description": src.get("description") or "", "status": first["key"], "status_category": first["category"],
                "priority": src.get("priority") or "medium", "type": src.get("type") or "routine",
                "points": src.get("points"), "custom_values": src.get("custom_values") or {},
                "assignee_id": assignee_ids[0] if assignee_ids else None, "assignee_ids": assignee_ids,
                "watcher_ids": src.get("watcher_ids") or [], "tags": src.get("tags") or [],
                "sprint_id": src.get("sprint_id"),
                "start_date": next_start.isoformat(), "due_date": next_start.isoformat(),
                "estimate_hours": src.get("estimate_hours") or 0, "logged_minutes": 0,
                "checklist": [{"id": new_id("ci"), "text": i["text"], "done": False} for i in src.get("checklist") or []],
                "parent_id": None,
                "recurring_id": tpl["recurring_id"], "repeat": tpl["frequency"],
                "created_by": tpl.get("created_by"), "created_at": now_utc().isoformat(),
                "updated_at": now_utc().isoformat(), "completed_at": None,
            }
            await insert_task(task_doc)
            next_start = _advance_date(next_start, tpl["frequency"])
        await db.recurring_tasks.update_one(
            {"recurring_id": tpl["recurring_id"]},
            {"$set": {"next_start": next_start.isoformat(), "last_spawned_at": now_utc().isoformat()}},
        )


async def _send_due_reminders():
    """In-app reminders for open tasks due today or tomorrow, and on the first day past due.
    Sent to the assignees (or the creator when there are none), once per task, day and kind."""
    today = local_today()
    days = {today.isoformat(): ("due_soon", "today"), (today + timedelta(days=1)).isoformat(): ("due_soon", "tomorrow"),
            (today - timedelta(days=1)).isoformat(): ("overdue", None)}
    async for t in db.tasks.find({"due_date": {"$in": list(days)}, "status_category": {"$ne": "done"}}, {"_id": 0}):
        if is_done(t):
            continue
        action, when = days[t["due_date"]]
        can_open = await project_people(t["org_id"], task_projects(t))
        for uid in task_assignees(t) or [t.get("created_by")]:
            if uid not in can_open:
                continue
            key = f"{t['task_id']}:{uid}:{action}:{today.isoformat()}"
            if await db.notifications.find_one({"reminder_key": key}, {"_id": 1}):
                continue
            await db.notifications.insert_one({
                "notification_id": new_id("ntf"), "org_id": t["org_id"], "user_id": uid, "actor_id": None,
                "task_id": t["task_id"], "task_title": t.get("title"), "kind": "deadline", "reminder_key": key,
                "activity": {"action": action, "when": when, "due": t["due_date"]},
                "read": False, "created_at": now_utc().isoformat(),
            })

# ----------------------
# GitHub / GitLab: webhooks link commits, branches and pull/merge requests to tasks by key
# ----------------------
class IntegrationSettings(BaseModel):
    enabled: Optional[bool] = None
    auto_progress: Optional[bool] = None   # PR/MR opened: To Do -> first "active" status
    auto_done: Optional[bool] = None       # "fixes KEY" merged / pushed to the default branch -> done

CLOSING_RE = _re_mod.compile(r"\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\b[\s:]+((?:[A-Za-z][A-Za-z0-9]{0,9}-\d{1,7}[\s,]*(?:and\s+)?)+)", _re_mod.I)

def _integration_view(org: dict) -> dict:
    i = org.get("integrations") or {}
    return {"enabled": bool(i.get("enabled")), "has_secret": bool(i.get("secret")),
            "auto_progress": i.get("auto_progress", True), "auto_done": i.get("auto_done", True)}

async def _require_org_admin(org_id: str, user: dict):
    m = await ensure_member(org_id, user["user_id"])
    if m["role"] not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only owner or admin can manage integrations")

@api.get("/orgs/{org_id}/integrations")
async def get_integrations(org_id: str, user: dict = Depends(get_current_user)):
    await _require_org_admin(org_id, user)
    return _integration_view(await db.organizations.find_one({"org_id": org_id}, {"_id": 0}))

@api.patch("/orgs/{org_id}/integrations")
async def update_integrations(org_id: str, body: IntegrationSettings, user: dict = Depends(get_current_user)):
    await _require_org_admin(org_id, user)
    changes = {f"integrations.{k}": v for k, v in body.model_dump(exclude_none=True).items()}
    if changes:
        await db.organizations.update_one({"org_id": org_id}, {"$set": changes})
    return _integration_view(await db.organizations.find_one({"org_id": org_id}, {"_id": 0}))

@api.post("/orgs/{org_id}/integrations/secret")
async def rotate_integration_secret(org_id: str, user: dict = Depends(get_current_user)):
    """A new webhook secret, shown once. The old one stops working at once."""
    await _require_org_admin(org_id, user)
    secret = secrets.token_hex(24)
    await db.organizations.update_one({"org_id": org_id}, {"$set": {"integrations.secret": secret}})
    return {"secret": secret}

@api.get("/orgs/{org_id}/tasks/{task_id}/links")
async def task_links(org_id: str, task_id: str, user: dict = Depends(get_current_user)):
    await require_task_access(org_id, task_id, user)
    return await db.task_links.find({"org_id": org_id, "task_id": task_id}, {"_id": 0}).sort("at", -1).to_list(200)

@api.get("/orgs/{org_id}/tasks/by-key/{key}")
async def task_by_key(org_id: str, key: str, user: dict = Depends(get_current_user)):
    task = await find_task_by_key(org_id, key)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return await require_task_access(org_id, task["task_id"], user)

async def _set_status_by_integration(org_id: str, task: dict, category: str, actor: str):
    """Move a task to its project's first status in `category`, recorded as done by GitHub/GitLab."""
    project = await db.projects.find_one({"project_id": task["project_id"]}, {"_id": 0})
    st = pick_status(project, None, category)
    if st["key"] == task.get("status"):
        return
    changes = {"status": st["key"], "status_category": st["category"], "updated_at": now_utc().isoformat(),
               "completed_at": now_utc().isoformat() if st["category"] == "done" else None}
    await db.tasks.update_one({"task_id": task["task_id"]}, {"$set": changes})
    await log_activity(org_id, {**task, **changes}, None, "updated", field="status", old=task.get("status"), new=st["key"], actor_name=actor)
    if st["category"] == "done":
        await _stop_task_timers(org_id, task, None, actor)

async def _link(org_id: str, keys, actor: str, **link):
    """Store a link on every task named in `keys`; returns the tasks."""
    found = []
    for key in dict.fromkeys(k.upper() for k in keys):
        task = await find_task_by_key(org_id, key)
        if not task:
            continue
        found.append(task)
        doc = {"org_id": org_id, "task_id": task["task_id"], **link, "at": link.get("at") or now_utc().isoformat()}
        old = await db.task_links.find_one_and_update({"task_id": task["task_id"], "url": link["url"]}, {"$set": doc}, upsert=True)
        if not old:
            await log_activity(org_id, task, None, "linked", quiet=True, kind=link["kind"], text=link.get("title") or link["ref"], url=link["url"], actor_name=actor)
    return found

def _keys(*texts) -> list:
    return ["-".join(m) for t in texts if t for m in TASK_KEY_RE.findall(t.upper())]

def _closing_keys(*texts) -> set:
    return {k for t in texts if t for m in CLOSING_RE.findall(t) for k in _keys(m)}

async def _handle_push(org_id: str, cfg: dict, provider: str, repo: str, repo_url: str, branch: str, default_branch: str, commits: list):
    actor = "GitHub" if provider == "github" else "GitLab"
    tree = f"{repo_url}/tree/{branch}" if provider == "github" else f"{repo_url}/-/tree/{branch}"
    if _keys(branch):
        await _link(org_id, _keys(branch), actor, kind="branch", provider=provider, repo=repo, ref=branch, title=branch, url=tree, state="open")
    for c in commits[:100]:
        msg = c.get("message") or ""
        tasks = await _link(org_id, _keys(msg, branch), actor, kind="commit", provider=provider, repo=repo, ref=c.get("id", "")[:12],
                            title=msg.splitlines()[0][:200] if msg else "", url=c.get("url") or tree,
                            author=(c.get("author") or {}).get("name"), at=c.get("timestamp"))
        if cfg.get("auto_done", True) and branch == default_branch:
            closing = {(await find_task_by_key(org_id, k) or {}).get("task_id") for k in _closing_keys(msg)}
            for t in tasks:
                if t["task_id"] in closing:
                    await _set_status_by_integration(org_id, t, "done", actor)

async def _handle_review(org_id: str, cfg: dict, provider: str, repo: str, number, title: str, body: str, url: str,
                         branch: str, author: str, state: str):
    """A pull request (GitHub) or merge request (GitLab). state: open, merged or closed."""
    actor = "GitHub" if provider == "github" else "GitLab"
    tasks = await _link(org_id, _keys(title, body, branch), actor, kind="pr", provider=provider, repo=repo, ref=str(number),
                        title=(title or "")[:200], url=url, author=author, state=state)
    closing = {(await find_task_by_key(org_id, k) or {}).get("task_id") for k in _closing_keys(title, body)}
    for t in tasks:
        if state == "open" and cfg.get("auto_progress", True) and status_category(t) == "todo":
            await _set_status_by_integration(org_id, t, "active", actor)
        elif state == "merged" and cfg.get("auto_done", True) and t["task_id"] in closing:
            await _set_status_by_integration(org_id, t, "done", actor)

async def _accept_delivery(org_id: str, delivery_id: str) -> bool:
    try:
        await db.webhook_deliveries.insert_one({"delivery_id": f"{org_id}:{delivery_id}", "at": now_utc()})
        return True
    except Exception:  # duplicate key: GitHub/GitLab retried a delivery we already handled
        return False

async def _integration_org(org_id: str) -> dict:
    org = await db.organizations.find_one({"org_id": org_id}, {"_id": 0, "integrations": 1}) or {}
    cfg = org.get("integrations") or {}
    if not cfg.get("enabled") or not cfg.get("secret"):
        raise HTTPException(status_code=404, detail="Integration is not enabled")
    return cfg

@app.post("/api/integrations/github/{org_id}")
async def github_webhook(org_id: str, request: Request):
    cfg = await _integration_org(org_id)
    raw = await request.body()
    expected = "sha256=" + hmac.new(cfg["secret"].encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, request.headers.get("X-Hub-Signature-256", "")):
        raise HTTPException(status_code=401, detail="Bad signature")
    event = request.headers.get("X-GitHub-Event", "")
    if event == "ping":
        return {"ok": True}
    if not await _accept_delivery(org_id, request.headers.get("X-GitHub-Delivery") or hashlib.sha256(raw).hexdigest()):
        return {"ok": True, "duplicate": True}
    p = json.loads(raw)
    repo = p.get("repository") or {}
    if event == "push" and (p.get("ref") or "").startswith("refs/heads/"):
        await _handle_push(org_id, cfg, "github", repo.get("full_name", ""), repo.get("html_url", ""), p["ref"][11:],
                           repo.get("default_branch"), p.get("commits") or [])
    elif event == "pull_request":
        pr = p.get("pull_request") or {}
        state = "merged" if pr.get("merged") else pr.get("state", "open")
        await _handle_review(org_id, cfg, "github", repo.get("full_name", ""), pr.get("number"), pr.get("title"), pr.get("body"),
                             pr.get("html_url", ""), (pr.get("head") or {}).get("ref"), (pr.get("user") or {}).get("login"), state)
    return {"ok": True}

@app.post("/api/integrations/gitlab/{org_id}")
async def gitlab_webhook(org_id: str, request: Request):
    cfg = await _integration_org(org_id)
    if not hmac.compare_digest(cfg["secret"], request.headers.get("X-Gitlab-Token", "")):
        raise HTTPException(status_code=401, detail="Bad token")
    raw = await request.body()
    if not await _accept_delivery(org_id, request.headers.get("X-Gitlab-Event-UUID") or hashlib.sha256(raw).hexdigest()):
        return {"ok": True, "duplicate": True}
    p = json.loads(raw)
    event = request.headers.get("X-Gitlab-Event", "")
    project = p.get("project") or {}
    repo, repo_url = project.get("path_with_namespace", ""), project.get("web_url", "")
    if event == "Push Hook" and (p.get("ref") or "").startswith("refs/heads/"):
        await _handle_push(org_id, cfg, "gitlab", repo, repo_url, p["ref"][11:], project.get("default_branch"), p.get("commits") or [])
    elif event == "Merge Request Hook":
        mr = p.get("object_attributes") or {}
        state = {"opened": "open", "merged": "merged"}.get(mr.get("state"), "closed")
        await _handle_review(org_id, cfg, "gitlab", repo, mr.get("iid"), mr.get("title"), mr.get("description"),
                             mr.get("url", ""), mr.get("source_branch"), (p.get("user") or {}).get("username"), state)
    return {"ok": True}

@app.post("/api/cron/due-reminders")
async def cron_due_reminders(request: Request):
    auth = request.headers.get("Authorization", "")
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    if not secret or not auth.startswith("Bearer ") or auth[7:] != secret:
        raise HTTPException(status_code=401, detail="Unauthorized")
    run_id = request.headers.get("X-Webhook-Id") or f"local-{now_utc().timestamp()}"
    if await db.cron_runs.find_one({"run_id": run_id}):
        return {"ok": True, "duplicate": True}
    await db.cron_runs.insert_one({"run_id": run_id, "at": now_utc().isoformat(), "name": "due-reminders"})
    await _send_due_reminders()  # quick: a few queries, done before replying
    return {"ok": True}

@app.post("/api/cron/spawn-recurring")
async def cron_spawn_recurring(request: Request):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    auth = request.headers.get("Authorization", "")
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    if not secret or not auth.startswith("Bearer ") or auth[7:] != secret:
        raise HTTPException(status_code=401, detail="Unauthorized")
    run_id = request.headers.get("X-Webhook-Id") or f"local-{now_utc().timestamp()}"
    dup = await db.cron_runs.find_one({"run_id": run_id})
    if dup:
        return {"ok": True, "duplicate": True}
    await db.cron_runs.insert_one({"run_id": run_id, "at": now_utc().isoformat(), "name": "spawn-recurring"})
    import asyncio as _asyncio
    _asyncio.create_task(_spawn_recurring())
    return {"ok": True, "queued": True}


# ----------------------
# Startup
# ----------------------
@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.users.create_index("user_id", unique=True)
    await db.organizations.create_index("org_id", unique=True)
    await db.memberships.create_index([("org_id", 1), ("user_id", 1)], unique=True)
    await db.projects.create_index("project_id", unique=True)
    await db.tasks.create_index("task_id", unique=True)
    await db.tasks.create_index("org_id")
    await db.sprints.create_index("sprint_id", unique=True)
    await db.time_entries.create_index("entry_id", unique=True)
    await db.invites.create_index("invite_id", unique=True)
    await db.invites.create_index("expires_at", expireAfterSeconds=0)  # TTL: Mongo deletes expired invites
    await db.password_resets.create_index("token_hash")
    await db.password_resets.create_index("expires_at", expireAfterSeconds=0)
    await db.task_activity.create_index([("org_id", 1), ("created_at", -1)])
    await db.notifications.create_index([("org_id", 1), ("user_id", 1), ("created_at", -1)])
    await db.notifications.create_index("reminder_key", sparse=True)
    await db.saved_views.create_index([("org_id", 1), ("owner_id", 1)])
    await db.docs.create_index([("org_id", 1), ("project_id", 1)])
    await db.docs.create_index("task_ids")
    await db.doc_revisions.create_index([("doc_id", 1), ("at", -1)])
    await db.tasks.create_index([("project_id", 1), ("number", 1)])
    await db.tasks.create_index("former_keys", sparse=True)
    await db.task_links.create_index([("task_id", 1), ("url", 1)], unique=True)
    await db.webhook_deliveries.create_index("delivery_id", unique=True)
    await db.webhook_deliveries.create_index("at", expireAfterSeconds=30 * 86400)
    await backfill_task_numbers()
    async for t in db.tasks.find({"task_id": {"$in": await db.task_activity.distinct("task_id", {"project_id": {"$exists": False}})}},
                                 {"_id": 0, "task_id": 1, "project_id": 1, "title": 1}):
        await db.task_activity.update_many({"task_id": t["task_id"], "project_id": {"$exists": False}},
                                           {"$set": {"project_id": t["project_id"], "task_title": t["title"]}})
    # Seed admin
    admin_email = os.environ.get("ADMIN_EMAIL", "widiardhana@gmail.com")
    admin_password = os.environ.get("ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD)
    existing = await db.users.find_one({"email": admin_email})
    if not existing:
        user_id = new_id("user")
        await db.users.insert_one({
            "user_id": user_id, "email": admin_email, "name": "Admin",
            "password_hash": hash_password(admin_password), "picture": None,
            "created_at": now_utc().isoformat()
        })
        org_id = new_id("org")
        await db.organizations.insert_one({
            "org_id": org_id, "name": "Acme Corp",
            "owner_id": user_id, "logo": None, "created_at": now_utc().isoformat()
        })
        await db.memberships.insert_one({
            "membership_id": new_id("mem"), "org_id": org_id,
            "user_id": user_id, "role": "owner", "created_at": now_utc().isoformat()
        })
        # Seed a demo project + sprint + tasks
        prj_id = new_id("prj")
        await db.projects.insert_one({
            "project_id": prj_id, "org_id": org_id,
            "name": "Web Redesign", "key": "WEB",
            "description": "Company website redesign project",
            "color": "#4F46E5", "status": "active", "created_by": user_id,
            "created_at": now_utc().isoformat()
        })
        await db.project_members.insert_one({
            "org_id": org_id, "project_id": prj_id, "user_id": user_id,
            "role": "lead", "added_at": now_utc().isoformat(), "added_by": user_id
        })
        spr_id = new_id("spr")
        await db.sprints.insert_one({
            "sprint_id": spr_id, "org_id": org_id, "project_id": prj_id,
            "name": "Sprint 1", "goal": "Launch new landing page",
            "start_date": now_utc().date().isoformat(),
            "end_date": (now_utc() + timedelta(days=14)).date().isoformat(),
            "status": "active", "created_at": now_utc().isoformat()
        })
        seed_tasks = [
            ("Design homepage hero", "in_progress", "high", 8),
            ("Set up analytics", "todo", "medium", 3),
            ("Write copy for pricing page", "review", "medium", 4),
            ("Fix mobile nav bug", "done", "high", 2),
            ("Daily standup", "todo", "low", 0.5),
        ]
        for i, (title, status, prio, est) in enumerate(seed_tasks):
            await insert_task({
                "task_id": new_id("tsk"), "org_id": org_id, "project_id": prj_id,
                "title": title, "description": "", "status": status,
                "priority": prio, "type": "task", "assignee_id": user_id,
                "sprint_id": spr_id,
                "start_date": now_utc().date().isoformat(),
                "due_date": (now_utc() + timedelta(days=i + 2)).date().isoformat(),
                "estimate_hours": est, "logged_minutes": 60 if status == "done" else 0,
                "created_by": user_id,
                "created_at": now_utc().isoformat(),
                "updated_at": now_utc().isoformat(),
                "completed_at": now_utc().isoformat() if status == "done" else None
            })
    else:
        # update password to match .env
        if not verify_password(admin_password, existing["password_hash"]):
            await db.users.update_one({"email": admin_email}, {"$set": {"password_hash": hash_password(admin_password)}})
    # Backfill: ensure every project has its creator as a project_member (idempotent), and default status
    all_projects = await db.projects.find({}, {"_id": 0}).to_list(5000)
    for p in all_projects:
        if not p.get("status"):
            await db.projects.update_one({"project_id": p["project_id"]}, {"$set": {"status": "active"}})
        exists = await db.project_members.find_one({"org_id": p["org_id"], "project_id": p["project_id"], "user_id": p.get("created_by")})
        if not exists and p.get("created_by"):
            await db.project_members.insert_one({
                "org_id": p["org_id"], "project_id": p["project_id"], "user_id": p["created_by"],
                "role": "lead", "added_at": now_utc().isoformat(), "added_by": p["created_by"]
            })
    app.state.timer_sweeper = asyncio.create_task(_timer_sweeper())
    logger.info("Startup complete")

@app.on_event("shutdown")
async def shutdown():
    app.state.timer_sweeper.cancel()
    client.close()

app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)

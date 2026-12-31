import React, { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useOrg } from "@/context/OrgContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  House, ListChecks, FolderOpen, Users, UsersThree, ChartBar, Trophy, CaretUpDown, Plus,
  SignOut, Buildings, Rocket, Pulse, ClockCounterClockwise, Timer, Target, MagnifyingGlass, Tray, Gear, UserCircle, List, X, Keyboard, Sun, Moon, Desktop, Question, Sparkle, BookOpen, SidebarSimple,
} from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import TaskTimer from "@/components/TaskTimer";
import NotificationBell from "@/components/NotificationBell";
import CommandPalette from "@/components/CommandPalette";
import { LATEST_VERSION, RELEASE_SEEN_KEY } from "@/content/releases";
import OrgSettingsDialog from "@/components/OrgSettingsDialog";

// Shortcuts shown by "?"; the keys are handled below and in TaskDetailPanel.
export const SHORTCUTS = [
  ["⌘ K / Ctrl K", "Search"],
  ["C", "New task"],
  ["G then M", "Go to My Work"],
  ["G then I", "Go to Inbox"],
  ["G then D", "Go to Dashboard"],
  ["G then T", "Go to Tasks (List)"],
  ["G then B", "Go to Tasks (Board)"],
  ["G then H", "Go to Help"],
  ["J / K", "Next / previous task in the task panel"],
  ["E", "Edit the title in the task panel"],
  ["Esc", "Close"],
  ["?", "Show these shortcuts"],
];
const GO = { m: "/my-work", i: "/inbox", d: "/dashboard", t: "/tasks?view=list", b: "/tasks?view=board", h: "/help" };

const NAV = [
  { to: "/my-work", label: "My Work", icon: Target, roles: ["owner", "admin", "manager", "member"] },
  { to: "/inbox", label: "Inbox", icon: Tray },
  { to: "/dashboard", label: "Dashboard", icon: House },
  { to: "/tasks", label: "Tasks", icon: ListChecks },
  { to: "/projects", label: "Projects", icon: FolderOpen },
  { to: "/docs", label: "Docs", icon: BookOpen },
  { to: "/sprints", label: "Sprints", icon: Rocket },
  { to: "/timesheet", label: "Timesheet", icon: Timer, roles: ["owner", "admin", "manager", "member"] },
  { to: "/team", label: "Team Activity", icon: Pulse, roles: ["owner", "admin", "manager"] },
  { to: "/activity", label: "Activity Log", icon: ClockCounterClockwise, roles: ["owner", "admin", "manager"] },
  { to: "/members", label: "Members", icon: Users, roles: ["owner", "admin", "manager", "member"] },
  { to: "/analytics", label: "Analytics", icon: ChartBar, roles: ["owner", "admin", "manager", "member"] },
  { to: "/leaderboard", label: "Leaderboard", icon: Trophy, roles: ["owner", "admin", "manager", "member"] },
  { to: "/all-users", label: "All Users", icon: UsersThree, superadmin: true },
  { to: "/help", label: "Help", icon: Question },
];

// Sidebar width on desktop, in px. Narrower than SNAP it becomes a rail with only the icons.
const SIDEBAR = { rail: 64, snap: 150, min: 200, normal: 256, max: 400 };
const sidebarWidth = (w) => (w < SIDEBAR.snap ? SIDEBAR.rail : Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Math.round(w))));

export default function AppShell() {
  const { user, logout } = useAuth();
  const { orgs, currentOrg, switchOrg, createOrg } = useOrg();
  const nav = useNavigate();
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [orgSettingsOpen, setOrgSettingsOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [navOpen, setNavOpen] = useState(false); // sidebar drawer on small screens
  const [searchOpen, setSearchOpen] = useState(false);
  const [side, setSide] = useState(() => sidebarWidth(Number(localStorage.getItem("sidebar_width")) || SIDEBAR.normal));
  const rail = side === SIDEBAR.rail;
  const wide = useRef(rail ? SIDEBAR.normal : side); // the width to go back to from the rail
  useEffect(() => { localStorage.setItem("sidebar_width", side); }, [side]);
  const toggleRail = () => {
    if (!rail) wide.current = side;
    setSide(rail ? wide.current : SIDEBAR.rail);
  };
  const hideInRail = rail ? "md:hidden" : "";
  const [keysOpen, setKeysOpen] = useState(false);
  // "New" on Help until this version's release notes have been opened.
  const [releaseNew, setReleaseNew] = useState(() => localStorage.getItem(RELEASE_SEEN_KEY) !== LATEST_VERSION);
  useEffect(() => {
    const seen = () => setReleaseNew(false);
    window.addEventListener("release-seen", seen);
    return () => window.removeEventListener("release-seen", seen);
  }, []);
  const { theme, setTheme } = useTheme();
  const gPressed = useRef(0);
  const role = currentOrg?.role;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen((o) => !o); return; }
      const el = e.target;
      if (e.metaKey || e.ctrlKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      const k = e.key.toLowerCase();
      if (Date.now() - gPressed.current < 1500 && GO[k]) {
        gPressed.current = 0;
        if (k !== "m" || role !== "guest") nav(GO[k]);
      } else if (k === "g") gPressed.current = Date.now();
      else if (e.key === "?") setKeysOpen(true);
      else if (k === "c" && role && role !== "guest" && !document.querySelector('[role="dialog"]')) nav("/tasks?new=1");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav, role]);
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  const handleLogout = async () => { await logout(); nav("/login"); };
  const initials = (user?.name || user?.email || "?").slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar: fixed drawer below md, stays in view from md up (only the menu scrolls) */}
      {navOpen && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setNavOpen(false)} aria-hidden />}
      <aside style={{ "--sidebar": `${side}px` }} data-testid="sidebar" className={`w-64 md:w-[var(--sidebar)] bg-card border-r border-slate-200 flex flex-col shrink-0 fixed inset-y-0 left-0 z-40 transition-transform md:sticky md:z-10 md:h-dvh md:translate-x-0 ${navOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className={`p-4 ${rail ? "md:p-2" : ""} border-b border-slate-200 flex items-center gap-1`}>
          <div className="flex-1 min-w-0">
          <DropdownMenu open={orgMenuOpen} onOpenChange={setOrgMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                data-testid="org-switcher-btn"
                title={rail ? currentOrg?.name : undefined}
                className={`w-full flex items-center gap-3 px-3 ${rail ? "md:px-2" : ""} py-2.5 rounded-lg hover:bg-slate-50 transition-colors group`}
              >
                <div className="w-8 h-8 rounded-md bg-indigo-600 text-white flex items-center justify-center text-sm font-semibold shrink-0 overflow-hidden">
                  {currentOrg?.logo ? (
                    <img src={currentOrg.logo} alt="" className="w-full h-full object-cover" />
                  ) : (
                    (currentOrg?.name || "?").slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className={`flex-1 text-left min-w-0 ${hideInRail}`}>
                  <div className="text-sm font-semibold text-slate-900 truncate">{currentOrg?.name || "Select workspace"}</div>
                  <div className="text-xs text-slate-500 capitalize">{currentOrg?.role || "—"}</div>
                </div>
                <CaretUpDown size={16} className={`text-slate-400 shrink-0 ${hideInRail}`} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel className="text-xs uppercase tracking-wider text-slate-500">Workspaces</DropdownMenuLabel>
              {orgs.map((o) => (
                <DropdownMenuItem key={o.org_id} onClick={() => switchOrg(o)} data-testid={`org-item-${o.org_id}`}>
                  <Buildings size={16} className="mr-2 text-slate-500" />
                  <span className="flex-1">{o.name}</span>
                  {o.org_id === currentOrg?.org_id && <span className="text-xs text-indigo-600">●</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { setOrgMenuOpen(false); setOrgSettingsOpen(true); }} data-testid="org-settings-menu">
                <Gear size={16} className="mr-2" /> Workspace settings
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { setOrgMenuOpen(false); setNewOrgOpen(true); }} data-testid="create-org-menu">
                <Plus size={16} className="mr-2" /> Create workspace
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0 md:hidden" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <X size={18} />
          </Button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV.filter((it) => !it.superadmin || user?.is_superadmin).filter((it) => !it.roles || it.roles.includes(currentOrg?.role)).map((it) => (
            <NavLink
              key={it.to} to={it.to}
              onClick={() => setNavOpen(false)}
              data-testid={`nav-${it.to.slice(1)}`}
              title={rail ? it.label : undefined} aria-label={it.label}
              className={({ isActive }) =>
                `relative flex items-center gap-3 px-3 ${rail ? "md:px-0 md:justify-center" : ""} py-2 rounded-md text-sm transition-colors ${
                  isActive ? "bg-indigo-50 text-indigo-700 font-medium" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`
              }
            >
              <it.icon size={18} weight="duotone" className="shrink-0" />
              <span className={`truncate ${hideInRail}`}>{it.label}</span>
              {it.to === "/help" && releaseNew && (
                <>
                  <span className={`ml-auto rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white ${hideInRail}`} data-testid="help-new-badge">New</span>
                  {rail && <span className="hidden md:block absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-600" aria-hidden />}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className={`p-3 ${rail ? "md:p-2" : ""} border-t border-slate-200`}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button data-testid="user-menu-btn" className="w-full flex items-center gap-3 px-2 py-2 rounded-md hover:bg-slate-50">
                <Avatar className="h-8 w-8">
                  <AvatarImage src={user?.picture} />
                  <AvatarFallback className="bg-slate-200 text-slate-700 text-xs">{initials}</AvatarFallback>
                </Avatar>
                <div className={`text-left flex-1 min-w-0 ${hideInRail}`}>
                  <div className="text-sm font-medium text-slate-900 truncate">{user?.name || "User"}</div>
                  <div className="text-xs text-slate-500 truncate">{user?.email}</div>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Account</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => nav("/profile")} data-testid="profile-menu">
                <UserCircle size={16} className="mr-2" /> Profile
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => nav("/help?tab=releases")} data-testid="whats-new-menu">
                <Sparkle size={16} className="mr-2" /> What's new
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setKeysOpen(true)} data-testid="shortcuts-menu">
                <Keyboard size={16} className="mr-2" /> Keyboard shortcuts
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-normal text-slate-500">Theme</DropdownMenuLabel>
              {[["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "System", Desktop]].map(([key, label, Icon]) => (
                <DropdownMenuItem key={key} onSelect={(e) => { e.preventDefault(); setTheme(key); }} data-testid={`theme-${key}`}>
                  <Icon size={16} className="mr-2" /> {label}
                  {theme === key && <span className="ml-auto text-indigo-600">✓</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleLogout} data-testid="logout-btn">
                <SignOut size={16} className="mr-2" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div role="separator" aria-orientation="vertical" aria-label="Sidebar width" tabIndex={0} title="Drag to resize, double-click to collapse"
          aria-valuenow={side} aria-valuemin={SIDEBAR.rail} aria-valuemax={SIDEBAR.max} data-testid="sidebar-resizer"
          className="hidden md:block absolute inset-y-0 -right-1 w-2 cursor-col-resize touch-none select-none hover:bg-indigo-200 active:bg-indigo-300 focus-visible:outline-none focus-visible:bg-indigo-300"
          onPointerDown={(e) => { if (!rail) wide.current = side; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setSide(sidebarWidth(e.clientX)); }}
          onDoubleClick={toggleRail}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setSide(side <= SIDEBAR.min ? SIDEBAR.rail : sidebarWidth(side - 20));
            else if (e.key === "ArrowRight") setSide(rail ? SIDEBAR.min : sidebarWidth(side + 20));
            else if (e.key === "Enter") toggleRail();
          }} />
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-card/80 backdrop-blur-xl border-b border-slate-200 flex items-center justify-between md:justify-end gap-3 px-4 md:px-6 sticky top-0 z-10">
          <Button variant="ghost" size="sm" className="h-9 w-9 p-0 md:hidden" onClick={() => setNavOpen(true)} aria-label="Open menu" data-testid="mobile-menu-btn">
            <List size={20} />
          </Button>
          <Button variant="ghost" size="sm" className="hidden md:inline-flex h-9 w-9 p-0 text-slate-500" onClick={toggleRail} data-testid="sidebar-toggle"
            aria-label={rail ? "Expand sidebar" : "Collapse sidebar"} title={rail ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!rail}>
            <SidebarSimple size={20} />
          </Button>
          <button type="button" onClick={() => setSearchOpen(true)} data-testid="search-btn"
            className="flex items-center gap-2 h-9 rounded-md border border-slate-200 bg-card px-3 text-sm text-slate-500 hover:border-slate-300 md:mr-auto md:w-72">
            <MagnifyingGlass size={16} />
            <span className="hidden sm:inline flex-1 text-left">Search…</span>
            <kbd className="hidden sm:inline text-[10px] font-mono rounded border border-slate-200 px-1.5 py-0.5 text-slate-400">{isMac ? "⌘K" : "Ctrl K"}</kbd>
          </button>
          <div className="flex items-center gap-2">
            <TaskTimer />
            <NotificationBell />
          </div>
        </header>
        <main className="flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>

      <Dialog open={newOrgOpen} onOpenChange={setNewOrgOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create workspace</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} placeholder="Workspace name" data-testid="new-org-name" />
            <Button
              className="w-full bg-indigo-600 hover:bg-indigo-700"
              onClick={async () => { if (!newOrgName.trim()) return; await createOrg(newOrgName.trim()); setNewOrgName(""); setNewOrgOpen(false); }}
              data-testid="submit-new-org"
            >Create</Button>
          </div>
        </DialogContent>
      </Dialog>

      <OrgSettingsDialog open={orgSettingsOpen} onOpenChange={setOrgSettingsOpen} />
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <Dialog open={keysOpen} onOpenChange={setKeysOpen}>
        <DialogContent className="sm:max-w-md" data-testid="shortcuts-dialog">
          <DialogHeader><DialogTitle>Keyboard shortcuts</DialogTitle></DialogHeader>
          <dl className="divide-y divide-slate-100 text-sm">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="flex items-center justify-between py-2">
                <dt className="text-slate-600">{what}</dt>
                <dd><kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-700">{keys}</kbd></dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-500">Shortcuts are off while you type in a field.</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

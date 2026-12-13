import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BookmarkSimple, Check, Star, Trash, UsersThree } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";

// "Views" menu of the Tasks page: save the current view and filters, open a saved one,
// and pick one to open by default (kept in this browser).
export default function SavedViews({ state, apply, skipDefault }) {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const [views, setViews] = useState([]);
  const [active, setActive] = useState(null);
  const [saving, setSaving] = useState(null); // {name, shared} while the save dialog is open
  const defaultKey = `task_default_view:${currentOrg?.org_id}`;
  const [defaultId, setDefaultId] = useState(() => localStorage.getItem(defaultKey));
  const appliedDefault = useRef(false);

  const load = async () => {
    const { data } = await api.get(`/orgs/${currentOrg.org_id}/views`);
    setViews(data);
    return data;
  };
  useEffect(() => {
    if (!currentOrg) return;
    load().then((data) => {
      if (appliedDefault.current || skipDefault) return;
      appliedDefault.current = true;
      const v = data.find((x) => x.view_id === localStorage.getItem(defaultKey));
      if (v) { apply(v.state); setActive(v.view_id); }
    }).catch(() => {});
  }, [currentOrg]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (v) => { apply(v.state); setActive(v.view_id); };
  const save = async () => {
    try {
      const { data } = await api.post(`/orgs/${currentOrg.org_id}/views`, { ...saving, state });
      setSaving(null);
      setActive(data.view_id);
      toast.success(`Saved view “${data.name}”`);
      load();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    }
  };
  const update = async (v) => {
    await api.patch(`/orgs/${currentOrg.org_id}/views/${v.view_id}`, { state });
    toast.success(`Updated “${v.name}”`);
    load();
  };
  const remove = async (v) => {
    if (!window.confirm(`Delete the view “${v.name}”?`)) return;
    await api.delete(`/orgs/${currentOrg.org_id}/views/${v.view_id}`);
    if (active === v.view_id) setActive(null);
    load();
  };
  const toggleDefault = (v) => {
    const next = defaultId === v.view_id ? null : v.view_id;
    if (next) localStorage.setItem(defaultKey, next); else localStorage.removeItem(defaultKey);
    setDefaultId(next);
  };

  const current = views.find((v) => v.view_id === active);
  const canShare = currentOrg?.role !== "guest";
  const row = (v) => {
    const mine = v.owner_id === user?.user_id;
    return (
      <DropdownMenuItem key={v.view_id} onSelect={() => open(v)} className="group gap-2" data-testid={`saved-view-${v.view_id}`}>
        <Check size={14} className={active === v.view_id ? "text-indigo-600" : "invisible"} />
        <span className="flex-1 truncate">{v.name}</span>
        {!mine && <span className="text-[10px] text-slate-400 truncate max-w-20">{v.owner_name}</span>}
        <button type="button" title={defaultId === v.view_id ? "Opens by default (click to unset)" : "Open this view by default"}
          onClick={(e) => { e.stopPropagation(); e.preventDefault(); toggleDefault(v); }}
          className={defaultId === v.view_id ? "text-amber-500" : "text-slate-300 hover:text-amber-500"} data-testid={`default-view-${v.view_id}`}>
          <Star size={14} weight={defaultId === v.view_id ? "fill" : "regular"} />
        </button>
        {mine && (
          <button type="button" title="Delete view" onClick={(e) => { e.stopPropagation(); e.preventDefault(); remove(v); }}
            className="text-slate-300 hover:text-red-600" data-testid={`delete-view-${v.view_id}`}><Trash size={14} /></button>
        )}
      </DropdownMenuItem>
    );
  };
  const mine = views.filter((v) => v.owner_id === user?.user_id && !v.shared);
  const shared = views.filter((v) => v.shared);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="h-10 gap-2 bg-card max-w-56" data-testid="views-menu">
            <BookmarkSimple size={15} className="text-slate-500 shrink-0" />
            <span className="truncate">{current ? current.name : "Views"}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          {mine.length > 0 && <DropdownMenuLabel className="text-xs text-slate-500">My views</DropdownMenuLabel>}
          {mine.map(row)}
          {shared.length > 0 && <DropdownMenuLabel className="text-xs text-slate-500 flex items-center gap-1.5"><UsersThree size={13} /> Shared with the workspace</DropdownMenuLabel>}
          {shared.map(row)}
          {views.length === 0 && <p className="px-2 py-2 text-xs text-slate-500">No saved views yet. Set filters, then save them here.</p>}
          <DropdownMenuSeparator />
          {current && current.owner_id === user?.user_id && (
            <DropdownMenuItem onSelect={() => update(current)} data-testid="update-view">Update “{current.name}” with current filters</DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setSaving({ name: "", shared: false })} data-testid="save-view">Save current view…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={Boolean(saving)} onOpenChange={(o) => !o && setSaving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Save view</DialogTitle></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); if (saving?.name.trim()) save(); }} className="space-y-4">
            <Input autoFocus placeholder="e.g. My open bugs" maxLength={80} value={saving?.name || ""}
              onChange={(e) => setSaving({ ...saving, name: e.target.value })} data-testid="view-name" />
            {canShare && (
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <Checkbox checked={Boolean(saving?.shared)} onCheckedChange={(v) => setSaving({ ...saving, shared: v === true })} data-testid="view-shared" />
                Share with everyone in this workspace
              </label>
            )}
            <p className="text-xs text-slate-500">Saves the layout (List, Board…), grouping, filters and search.</p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSaving(null)}>Cancel</Button>
              <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700" disabled={!saving?.name.trim()} data-testid="view-save-btn">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

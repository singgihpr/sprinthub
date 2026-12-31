import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { UserPlus, DotsThree, PaperPlaneTilt, Key, UserMinus } from "@phosphor-icons/react";
import { useAuth } from "@/context/AuthContext";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

const ROLES = [
  { value: "owner", label: "Owner", hint: "Full control, including other owners" },
  { value: "admin", label: "Admin", hint: "Manages members, settings and all projects" },
  { value: "manager", label: "Manager", hint: "Creates projects and sprints, sees team activity" },
  { value: "member", label: "Member", hint: "Works on tasks in projects they're added to" },
  { value: "guest", label: "Guest / Client", hint: "Views and comments on their projects only" },
];
const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.value, r.label]));

export default function Members() {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const myRole = currentOrg?.role;
  const canManage = ["owner", "admin"].includes(myRole);
  // Only owners may grant or change the owner role.
  const roleOptions = ROLES.filter((r) => myRole === "owner" || r.value !== "owner")
    .map((r) => ({ value: r.value, label: `${r.label} — ${r.hint}` }));
  const [members, setMembers] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: "", name: "", role: "member" });
  const [removing, setRemoving] = useState(null); // member awaiting confirmation

  const load = async () => {
    if (!currentOrg) return;
    const { data } = await api.get(`/orgs/${currentOrg.org_id}/members`);
    setMembers(data);
  };
  useEffect(() => { load(); }, [currentOrg]);

  const invite = async () => {
    if (!form.email || !form.name) return;
    try {
      await api.post(`/orgs/${currentOrg.org_id}/members`, form);
      toast.success(`Invite sent to ${form.email}`);
      setForm({ email: "", name: "", role: "member" });
      setOpen(false); load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const changeRole = async (m, role) => {
    if (role === m.role) return;
    try {
      await api.patch(`/orgs/${currentOrg.org_id}/members/${m.user_id}`, { role });
      toast.success(`${m.name || m.email} is now ${ROLE_LABEL[role]}`);
      load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const act = async (m, path, done) => {
    try {
      await api.post(`/orgs/${currentOrg.org_id}/members/${m.user_id}/${path}`);
      toast.success(done);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };
  const remove = async () => {
    const m = removing;
    setRemoving(null);
    try {
      await api.delete(`/orgs/${currentOrg.org_id}/members/${m.user_id}`);
      toast.success(m.invited ? `Invite for ${m.email} cancelled` : `${m.name || m.email} was removed from the workspace`);
      load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };
  // Owners and Admins act on others; only an Owner acts on an Owner.
  const canActOn = (m) => canManage && m.user_id !== user?.user_id && (myRole === "owner" || m.role !== "owner");

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">People</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Members</h1>
        </div>
        {canManage && (
          <Button className="bg-indigo-600 hover:bg-indigo-700 gap-2" onClick={() => setOpen(true)} data-testid="invite-member-btn">
            <UserPlus size={16} weight="bold" /> Invite member
          </Button>
        )}
      </div>

      <Card className="border-slate-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left px-6 py-3 font-medium">Member</th>
              <th className="text-left px-6 py-3 font-medium">Role</th>
              <th className="text-left px-6 py-3 font-medium hidden sm:table-cell">Joined</th>
              {canManage && <th className="px-6 py-3" />}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.user_id} className="border-t border-slate-100 hover:bg-slate-50/50" data-testid={`member-row-${m.user_id}`}>
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-9 w-9">
                      <AvatarImage src={m.picture} />
                      <AvatarFallback className="bg-indigo-100 text-indigo-700 text-xs">{(m.name || m.email).slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="font-medium text-slate-900">{m.name || "—"}</div>
                      <div className="text-xs text-slate-500">{m.email}</div>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4">
                  {canManage && (myRole === "owner" || m.role !== "owner") ? (
                    <Combobox value={m.role} onValueChange={(v) => changeRole(m, v)}
                      options={ROLES.filter((r) => myRole === "owner" || r.value !== "owner").map((r) => ({ value: r.value, label: r.label }))}
                      className="h-9 w-44 bg-card inline-flex" data-testid={`member-role-${m.user_id}`} />
                  ) : (
                    <Badge variant="secondary">{ROLE_LABEL[m.role] || m.role}</Badge>
                  )}
                  {m.invited && <Badge variant="outline" className="ml-2 text-amber-600 border-amber-300 bg-amber-50">Invited</Badge>}
                  {m.disabled && <Badge variant="outline" className="ml-2 text-red-600 border-red-300 bg-red-50">Disabled</Badge>}
                </td>
                <td className="px-6 py-4 text-slate-500 text-xs hidden sm:table-cell">{m.created_at?.slice(0, 10) || "—"}</td>
                {canManage && (
                  <td className="px-4 py-4 text-right">
                    {canActOn(m) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={`Actions for ${m.name || m.email}`} data-testid={`member-actions-${m.user_id}`}>
                            <DotsThree size={18} weight="bold" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {m.invited ? (
                            <DropdownMenuItem onSelect={() => act(m, "resend-invite", `Invite sent again to ${m.email}`)} data-testid="member-resend-invite">
                              <PaperPlaneTilt size={15} className="mr-2" /> Resend invite
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => act(m, "password-reset", `Password reset link sent to ${m.email}`)} data-testid="member-password-reset">
                              <Key size={15} className="mr-2" /> Send password reset
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-red-600 focus:text-red-600" onSelect={() => setRemoving(m)} data-testid="member-remove">
                            <UserMinus size={15} className="mr-2" /> {m.invited ? "Cancel invite" : "Remove from workspace"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <AlertDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removing?.invited ? "Cancel this invite?" : `Remove ${removing?.name || removing?.email}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.invited
                ? `The invite link sent to ${removing?.email} stops working and they leave the member list.`
                : "They lose access to this workspace, are taken off its projects and unassigned from its tasks, and a running timer is stopped and saved. Their time entries, comments and activity stay. Their account and other workspaces are not affected."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={remove} data-testid="member-remove-confirm">
              {removing?.invited ? "Cancel invite" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Invite member</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Full name</Label><Input className="mt-1.5" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="invite-name-input" /></div>
            <div><Label>Email</Label><Input className="mt-1.5" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="invite-email-input" /></div>
            <div><Label>Role</Label>
              <Combobox value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}
                options={roleOptions}
                className="mt-1.5" />
            </div>
            <p className="text-xs text-slate-500">We'll email them an invite link to set their password. Registered users are added instantly.</p>
            <Button className="w-full bg-indigo-600 hover:bg-indigo-700" onClick={invite} data-testid="invite-submit-btn">Add member</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

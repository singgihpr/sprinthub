import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ClockCounterClockwise, FileText, Plus, Trash, X, Folder, FolderOpen, FolderPlus, UploadSimple, Lock, DownloadSimple } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { inProject, personName } from "@/lib/tasks";
import { DOC_TEMPLATES } from "@/content/docTemplates";
import RichTextEditor from "@/components/RichTextEditor";
import TaskAttachments, { FileIcon, IMAGE_TYPES, MAX_BYTES, fmtSize, openAttachment } from "@/components/TaskAttachments";
import DocsFiles from "@/components/DocsFiles";
import PeoplePicker from "@/components/PeoplePicker";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const WORKSPACE = "__workspace__";
const fmt = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const byKind = (a, b) => (b.kind === "folder") - (a.kind === "folder"); // folders first, otherwise keep the title order

function ItemIcon({ d, open }) {
  if (d.kind === "folder") return open ? <FolderOpen size={14} className="shrink-0 text-amber-500" /> : <Folder size={14} className="shrink-0 text-amber-500" />;
  if (d.kind === "file") return <FileIcon contentType={d.file?.content_type} name={d.file?.filename} size={14} className="shrink-0" />;
  return <FileText size={14} className="shrink-0 text-slate-400" />;
}

// Preview of a file item: images inline, PDFs in a frame, anything else a download.
function FilePreview({ url, file }) {
  const [src, setSrc] = useState(null);
  const pdf = file.content_type === "application/pdf";
  const image = IMAGE_TYPES.includes(file.content_type);
  useEffect(() => {
    if (!pdf && !image) return undefined;
    let href;
    api.get(url, { responseType: "blob" }).then(({ data }) => { href = URL.createObjectURL(new Blob([data], { type: file.content_type })); setSrc(href); }).catch(() => {});
    return () => href && URL.revokeObjectURL(href);
  }, [url, pdf, image, file.content_type]);
  if (image) return src ? <img src={src} alt={file.filename} className="max-h-[60vh] rounded border border-slate-200" data-testid="file-preview" /> : null;
  if (pdf) return src ? <iframe src={src} title={file.filename} className="w-full h-[70vh] rounded border border-slate-200" data-testid="file-preview" /> : null;
  return (
    <div className="rounded-lg border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
      <FileIcon contentType={file.content_type} name={file.filename} size={36} className="mx-auto mb-2" />
      No preview for this file type. Use Download to open it.
    </div>
  );
}

// Docs / wiki: a tree of pages per project and for the whole workspace, with a rich text
// editor that saves on blur, revision history, links to tasks and guest visibility.
export default function Docs() {
  const { currentOrg } = useOrg();
  const canEdit = currentOrg?.role !== "guest";
  const { docId } = useParams();
  const [params, setParams] = useSearchParams();
  const projectFilter = params.get("project");
  const navigate = useNavigate();
  const [docs, setDocs] = useState([]);
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState({});
  const [tasks, setTasks] = useState([]);
  const [doc, setDoc] = useState(null);
  const [status, setStatus] = useState(""); // "Saving…" / "Saved"
  const [creating, setCreating] = useState(null); // {place, parent_id, template}
  const [history, setHistory] = useState(null); // revisions while the dialog is open
  const [dropOn, setDropOn] = useState(null);    // group or folder being dragged over
  const fileInput = useRef(null);
  const uploadTo = useRef(null);                 // {place, parent_id} for the file input
  const tab = params.get("tab") === "files" ? "files" : "tree";
  const setTab = (t) => { const next = new URLSearchParams(params); if (t === "files") next.set("tab", "files"); else next.delete("tab"); setParams(next); };
  const base = currentOrg && `/orgs/${currentOrg.org_id}`;

  const loadList = useCallback(async () => {
    if (!base) return;
    const { data } = await api.get(`${base}/docs`);
    setDocs(data);
  }, [base]);
  useEffect(() => {
    if (!base) return;
    loadList();
    api.get(`${base}/projects`).then(({ data }) => setProjects(data));
    api.get(`${base}/members`).then(({ data }) => setMembers(Object.fromEntries(data.map((m) => [m.user_id, m])))).catch(() => {});
    api.get(`${base}/tasks`).then(({ data }) => setTasks(data)).catch(() => {});
  }, [base, loadList]);
  useEffect(() => {
    if (!base || !docId) { setDoc(null); return; }
    api.get(`${base}/docs/${docId}`).then(({ data }) => setDoc(data)).catch(() => { setDoc(null); toast.error("Doc not found"); });
    setStatus("");
  }, [base, docId]);

  const save = async (fields, { force = false } = {}) => {
    setStatus("Saving…");
    try {
      const { data } = await api.patch(`${base}/docs/${doc.doc_id}`, { ...fields, ...(force ? {} : { base_updated_at: doc.updated_at }) });
      setDoc(data);
      setStatus("Saved");
      if (["title", "project_id", "parent_id", "guest_visible", "allowed_user_ids", "restricted"].some((k) => k in fields)) loadList();
    } catch (e) {
      setStatus("");
      if (e.response?.status === 409) {
        toast.error("Someone else changed this doc.", {
          duration: 15000,
          action: { label: "Overwrite", onClick: () => save(fields, { force: true }) },
          cancel: { label: "Reload", onClick: () => api.get(`${base}/docs/${doc.doc_id}`).then(({ data }) => setDoc(data)) },
        });
      } else {
        toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Could not save");
      }
    }
  };

  const create = async () => {
    const tpl = DOC_TEMPLATES.find((t) => t.key === creating.template);
    const place = { project_id: creating.place === WORKSPACE ? null : creating.place, parent_id: creating.parent_id || null };
    try {
      const { data } = await api.post(`${base}/docs`, creating.kind === "folder"
        ? { title: creating.name.trim() || "New folder", kind: "folder", ...place }
        : { title: tpl.title(), body: tpl.body, template: tpl.key, ...place });
      setCreating(null);
      await loadList();
      navigate(`/docs/${data.doc_id}`);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail));
    }
  };
  const remove = async () => {
    const what = { folder: "Its contents move up one level.", file: "The file is deleted for everyone.", page: "Its sub-pages move up one level." }[doc.kind || "page"];
    if (!window.confirm(`Delete “${doc.title}”? ${what}`)) return;
    try {
      await api.delete(`${base}/docs/${doc.doc_id}`);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Could not delete");
      return;
    }
    toast.success("Deleted");
    await loadList();
    navigate("/docs");
  };

  // Files dropped or picked become items of their own in the tree.
  const uploadFiles = async (files, place, parentId) => {
    let done = 0;
    for (const f of files) {
      if (f.size > MAX_BYTES) { toast.error(`${f.name} is larger than 25 MB`); continue; }
      const body = new FormData();
      body.append("file", f);
      body.append("project_id", place === WORKSPACE ? "" : place);
      body.append("parent_id", parentId || "");
      try {
        await api.post(`${base}/docs/upload`, body);
        done += 1;
      } catch (e) {
        toast.error(formatApiErrorDetail(e.response?.data?.detail) || `Could not upload ${f.name}`);
      }
    }
    if (done) toast.success(`Uploaded ${done} file${done === 1 ? "" : "s"}`);
    loadList();
  };
  // Where Upload puts files: the open folder or page, else the filtered project or the workspace.
  const defaultTarget = () => {
    if (doc && doc.kind !== "file") return { place: doc.project_id || WORKSPACE, parent_id: doc.doc_id };
    if (doc) return { place: doc.project_id || WORKSPACE, parent_id: doc.parent_id || "" };
    return { place: projectFilter || WORKSPACE, parent_id: "" };
  };
  const pickFiles = (target) => { uploadTo.current = target || defaultTarget(); fileInput.current?.click(); };
  const dropProps = (key, place, parentId) => canEdit ? {
    onDragOver: (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setDropOn(key); } },
    onDragLeave: () => setDropOn(null),
    onDrop: (e) => { e.preventDefault(); setDropOn(null); uploadFiles([...e.dataTransfer.files], place, parentId); },
  } : {};
  const openHistory = async () => {
    const { data } = await api.get(`${base}/docs/${doc.doc_id}/revisions`);
    setHistory(data);
  };
  const restore = async (rev) => {
    const { data } = await api.post(`${base}/docs/${doc.doc_id}/restore/${rev.revision_id}`);
    setDoc(data);
    setHistory(null);
    toast.success(`Restored the version from ${fmt(rev.at)}`);
    loadList();
  };

  // Tree: workspace docs first, then one group per project.
  const groups = useMemo(() => {
    const byParent = {};
    docs.forEach((d) => { (byParent[d.parent_id || "root"] = byParent[d.parent_id || "root"] || []).push(d); });
    Object.values(byParent).forEach((list) => list.sort(byKind));
    const roots = (pid) => (byParent.root || []).filter((d) => (d.project_id || null) === pid);
    const list = projects
      .filter((p) => !projectFilter || p.project_id === projectFilter)
      .map((p) => ({ key: p.project_id, label: p.name, tag: p.key, roots: roots(p.project_id) }))
      .filter((g) => canEdit || g.roots.length);
    if (canEdit && !projectFilter) list.unshift({ key: WORKSPACE, label: "Workspace", roots: roots(null) });
    return { list, byParent };
  }, [docs, projects, projectFilter, canEdit]);

  const renderNode = (d, depth) => (
    <li key={d.doc_id}>
      <Link to={`/docs/${d.doc_id}${projectFilter ? `?project=${projectFilter}` : ""}`} data-testid={`doc-link-${d.doc_id}`}
        className={`flex items-center gap-1.5 rounded px-2 py-1 text-sm truncate ${d.doc_id === docId ? "bg-indigo-50 text-indigo-700 font-medium" : "text-slate-700 hover:bg-slate-100"}`}
        style={{ paddingLeft: 8 + depth * 14 }}>
        <ItemIcon d={d} open={d.doc_id === docId} />
        <span className="truncate">{d.title || "Untitled"}</span>
        {d.allowed_user_ids && <Lock size={11} className="shrink-0 text-slate-400" aria-label="Restricted" />}
      </Link>
      {(groups.byParent[d.doc_id] || []).length > 0 && <ul>{groups.byParent[d.doc_id].map((c) => renderNode(c, depth + 1))}</ul>}
    </li>
  );

  // A doc's possible parents: same place, not itself or below it.
  const parentOptions = useMemo(() => {
    if (!doc) return [];
    const below = new Set([doc.doc_id]);
    let grew = true;
    while (grew) {
      grew = false;
      docs.forEach((d) => { if (below.has(d.parent_id) && !below.has(d.doc_id)) { below.add(d.doc_id); grew = true; } });
    }
    return [{ value: "", label: "— Top level —" },
      ...docs.filter((d) => d.kind !== "file" && (d.project_id || null) === (doc.project_id || null) && !below.has(d.doc_id)).map((d) => ({ value: d.doc_id, label: d.title }))];
  }, [doc, docs]);
  const placeOptions = [{ value: WORKSPACE, label: "Workspace (all members)" }, ...projects.map((p) => ({ value: p.project_id, label: p.name }))];
  const linked = doc ? tasks.filter((t) => (doc.task_ids || []).includes(t.task_id)) : [];
  const taskOptions = doc ? tasks
    .filter((t) => !(doc.task_ids || []).includes(t.task_id) && (!doc.project_id || inProject(t, doc.project_id)))
    .map((t) => ({ value: t.task_id, label: t.title })) : [];
  const filterProject = projects.find((p) => p.project_id === projectFilter);
  const docMap = useMemo(() => Object.fromEntries(docs.map((d) => [d.doc_id, d])), [docs]);
  // The nearest restricted folder or page above the open item, whose limit applies to it too.
  const restrictedAbove = useMemo(() => {
    let cur = doc && docMap[doc.parent_id];
    while (cur) { if (cur.allowed_user_ids) return cur; cur = docMap[cur.parent_id]; }
    return null;
  }, [doc, docMap]);
  const children = doc ? (groups.byParent[doc.doc_id] || []) : [];
  const memberList = Object.values(members);

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Knowledge</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Docs</h1>
          <p className="text-sm text-slate-500 mt-2">Meeting notes, specs, SOPs and anything the team should be able to find.</p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <input ref={fileInput} type="file" multiple className="hidden" data-testid="docs-upload-input"
              onChange={(e) => { const t = uploadTo.current || defaultTarget(); uploadFiles([...e.target.files], t.place, t.parent_id); e.target.value = ""; }} />
            <Button variant="outline" className="gap-2" onClick={() => pickFiles()} data-testid="docs-upload-btn"><UploadSimple size={16} /> Upload</Button>
            <Button variant="outline" className="gap-2" data-testid="new-folder-btn"
              onClick={() => setCreating({ kind: "folder", name: "", ...defaultTarget() })}><FolderPlus size={16} /> New folder</Button>
            <Button className="bg-indigo-600 hover:bg-indigo-700 gap-2" data-testid="new-doc-btn"
              onClick={() => setCreating({ kind: "page", template: "blank", ...defaultTarget() })}>
              <Plus size={16} weight="bold" /> New page
            </Button>
          </div>
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="tree" data-testid="docs-tab-tree">Pages &amp; files</TabsTrigger>
          <TabsTrigger value="files" data-testid="docs-tab-files">All files</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "files" ? <DocsFiles projects={projects} members={members} projectFilter={projectFilter} onChanged={loadList} /> : (

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-4" data-testid="doc-tree">
          {filterProject && (
            <button type="button" onClick={() => setParams({})} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700">
              {filterProject.name} <X size={12} />
            </button>
          )}
          {groups.list.map((g) => (
            <section key={g.key} {...dropProps(g.key, g.key, "")} data-testid={`doc-group-${g.key}`}
              className={`rounded-md ${dropOn === g.key ? "ring-2 ring-indigo-400 bg-indigo-50/50" : ""}`}>
              <div className="flex items-center justify-between px-2 mb-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 truncate">{g.label}</span>
                {canEdit && (
                  <button type="button" title={`New page in ${g.label}`} aria-label={`New page in ${g.label}`} className="text-slate-400 hover:text-indigo-600"
                    onClick={() => setCreating({ kind: "page", place: g.key, parent_id: "", template: "blank" })} data-testid={`new-doc-in-${g.key}`}><Plus size={14} /></button>
                )}
              </div>
              {g.roots.length ? <ul>{g.roots.map((d) => renderNode(d, 0))}</ul> : <p className="px-2 text-xs text-slate-400">{canEdit ? "Nothing yet. Drop files here." : "No docs yet."}</p>}
            </section>
          ))}
          {groups.list.length === 0 && <p className="text-sm text-slate-500">No docs shared with you yet.</p>}
        </aside>

        <main className="min-w-0">
          {!doc ? (
            <div className="rounded-lg border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
              {docId ? "Loading…" : "Pick a page, folder or file on the left, create a new one, or drop files on a group to upload them."}
            </div>
          ) : (
            <article className="bg-card border border-slate-200 rounded-lg p-5 md:p-8 space-y-5" data-testid="doc-view">
              <div className="flex flex-wrap items-start gap-3">
                <input key={`t-${doc.doc_id}`} defaultValue={doc.title} readOnly={!canEdit} aria-label="Title" data-testid="doc-title"
                  onBlur={(e) => canEdit && e.target.value.trim() !== doc.title && save({ title: e.target.value.trim() || "Untitled" })}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className="flex-1 min-w-0 bg-transparent font-display text-3xl font-semibold text-slate-900 outline-none" />
                {canEdit && (
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-400 mr-2" data-testid="doc-status">{status}</span>
                    {(doc.kind || "page") === "page" && <Button variant="ghost" size="sm" className="gap-1.5" onClick={openHistory} data-testid="doc-history"><ClockCounterClockwise size={15} /> History</Button>}
                    <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" onClick={remove} aria-label="Delete doc" data-testid="doc-delete"><Trash size={15} /></Button>
                  </div>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Updated {fmt(doc.updated_at)} by {personName(members[doc.updated_by]) || "someone"}
              </p>

              {canEdit && (
                <div className="grid gap-3 sm:grid-cols-2 text-sm">
                  <label className="space-y-1"><span className="text-xs text-slate-500">Location</span>
                    <Combobox value={doc.project_id || WORKSPACE} options={placeOptions} className="h-9 w-full" data-testid="doc-place"
                      onValueChange={(v) => v && save({ project_id: v === WORKSPACE ? "" : v })} />
                  </label>
                  <label className="space-y-1"><span className="text-xs text-slate-500">Parent folder or page</span>
                    <Combobox value={doc.parent_id || ""} options={parentOptions} className="h-9 w-full" data-testid="doc-parent"
                      onValueChange={(v) => save({ parent_id: v || "" })} />
                  </label>
                  {doc.project_id && (
                    <label className="flex items-center gap-2 sm:col-span-2">
                      <Switch checked={Boolean(doc.guest_visible)} onCheckedChange={(v) => save({ guest_visible: v })} data-testid="doc-guest-visible" />
                      <span className="text-slate-700">Visible to guests of this project</span>
                    </label>
                  )}
                  <div className="space-y-1 sm:col-span-2" data-testid="doc-access">
                    <span className="text-xs text-slate-500">Access</span>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Combobox value={doc.allowed_user_ids ? "some" : "all"} className="h-9 w-full" data-testid="doc-access-mode"
                        options={[{ value: "all", label: `Everyone with access to ${doc.project_id ? projects.find((p) => p.project_id === doc.project_id)?.name || "the project" : "the workspace"}` },
                          { value: "some", label: "Only selected people" }]}
                        onValueChange={(v) => v && (v === "some" ? !doc.allowed_user_ids && save({ allowed_user_ids: [] }) : doc.allowed_user_ids && save({ restricted: false }))} />
                      {doc.allowed_user_ids && (
                        <PeoplePicker value={doc.allowed_user_ids} onChange={(ids) => save({ allowed_user_ids: ids })} members={memberList} placeholder="Only you" data-testid="doc-access-people" />
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {doc.allowed_user_ids ? "Only the people chosen, the creator, Owners and Admins can see this" + (doc.kind === "page" ? " page" : doc.kind === "folder" ? " folder and everything in it" : " file") + ". " : ""}
                      {restrictedAbove && <>Limited by <Link to={`/docs/${restrictedAbove.doc_id}`} className="text-indigo-600 hover:underline">{restrictedAbove.title}</Link>.</>}
                    </p>
                  </div>
                </div>
              )}

              {doc.kind === "folder" && (
                <div className="space-y-3">
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md" data-testid="folder-items">
                    {children.map((c) => (
                      <li key={c.doc_id}>
                        <Link to={`/docs/${c.doc_id}`} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50">
                          <ItemIcon d={c} />
                          <span className="truncate flex-1">{c.title}</span>
                          {c.kind === "file" && <span className="text-xs text-slate-500">{fmtSize(c.file?.size || 0)}</span>}
                          {c.allowed_user_ids && <Lock size={11} className="text-slate-400" aria-label="Restricted" />}
                        </Link>
                      </li>
                    ))}
                    {children.length === 0 && <li className="px-3 py-4 text-sm text-slate-400">This folder is empty.</li>}
                  </ul>
                  {canEdit && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" {...dropProps(`folder-${doc.doc_id}`, doc.project_id || WORKSPACE, doc.doc_id)}
                        onClick={() => pickFiles({ place: doc.project_id || WORKSPACE, parent_id: doc.doc_id })} data-testid="folder-drop"
                        className={`flex-1 min-w-[240px] rounded-md border-2 border-dashed px-3 py-4 text-xs text-slate-500 ${dropOn === `folder-${doc.doc_id}` ? "border-indigo-400 bg-indigo-50" : "border-slate-200"}`}>
                        Drop files here or click to upload (max 25 MB each)
                      </button>
                      <Button variant="outline" size="sm" className="gap-1.5 self-center"
                        onClick={() => setCreating({ kind: "page", template: "blank", place: doc.project_id || WORKSPACE, parent_id: doc.doc_id })}><Plus size={14} /> New page here</Button>
                    </div>
                  )}
                </div>
              )}

              {doc.kind === "file" && doc.file && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
                    <FileIcon contentType={doc.file.content_type} name={doc.file.filename} />
                    <span className="truncate">{doc.file.filename}</span>
                    <span>{fmtSize(doc.file.size)}</span>
                    <span>uploaded by {personName(members[doc.created_by])} {fmt(doc.created_at)}</span>
                    <Button variant="outline" size="sm" className="gap-1.5 ml-auto" data-testid="file-download"
                      onClick={() => openAttachment(`${base}/docs/${doc.doc_id}/attachments/${doc.file.attachment_id}`, doc.file)}><DownloadSimple size={14} /> Download</Button>
                  </div>
                  <FilePreview key={doc.doc_id} url={`${base}/docs/${doc.doc_id}/attachments/${doc.file.attachment_id}`} file={doc.file} />
                </div>
              )}

              {(doc.kind || "page") === "page" && (<>
              <div className="space-y-2">
                <div className="text-xs text-slate-500">Linked tasks</div>
                <div className="flex flex-wrap items-center gap-2" data-testid="doc-tasks">
                  {linked.map((t) => (
                    <span key={t.task_id} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs">
                      <Link to={`/tasks?task=${t.task_id}`} className="text-indigo-600 hover:underline">{t.title}</Link>
                      {canEdit && <button type="button" aria-label={`Unlink ${t.title}`} className="text-slate-400 hover:text-red-600"
                        onClick={() => save({ task_ids: doc.task_ids.filter((x) => x !== t.task_id) })}><X size={11} /></button>}
                    </span>
                  ))}
                  {linked.length === 0 && !canEdit && <span className="text-xs text-slate-400">None</span>}
                  {canEdit && (
                    <Combobox value="" placeholder="Link a task…" options={taskOptions} className="h-8 w-56" data-testid="doc-link-task"
                      onValueChange={(v) => v && save({ task_ids: [...(doc.task_ids || []), v] })} />
                  )}
                </div>
              </div>

              <div className="[&_.ProseMirror]:min-h-[45vh]" data-testid="doc-body">
                <RichTextEditor key={`${doc.doc_id}-${canEdit}`} value={doc.body} editable={canEdit}
                  placeholder="Start writing…" onSave={(html) => save({ body: html })} />
              </div>

              <div className="mt-8" data-testid="doc-attachments">
                <TaskAttachments key={doc.doc_id} base={`${base}/docs/${doc.doc_id}/attachments`} members={memberList} canEdit={canEdit} />
              </div>
              </>)}
            </article>
          )}
        </main>
      </div>
      )}

      <Dialog open={Boolean(creating)} onOpenChange={(o) => !o && setCreating(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{creating?.kind === "folder" ? "New folder" : "New page"}</DialogTitle></DialogHeader>
          {creating && (
            <div className="space-y-4 text-sm">
              {creating.kind === "folder" ? (
                <label className="block space-y-1"><span className="text-xs text-slate-500">Name</span>
                  <Input autoFocus value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} placeholder="e.g. Contracts"
                    onKeyDown={(e) => e.key === "Enter" && create()} data-testid="new-folder-name" />
                </label>
              ) : (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Template">
                {DOC_TEMPLATES.map((t) => (
                  <button key={t.key} type="button" role="radio" aria-checked={creating.template === t.key} data-testid={`doc-template-${t.key}`}
                    onClick={() => setCreating({ ...creating, template: t.key })}
                    className={`rounded-md border px-3 py-2 text-left ${creating.template === t.key ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 hover:bg-slate-50"}`}>
                    {t.label}
                  </button>
                ))}
              </div>
              )}
              <label className="block space-y-1"><span className="text-xs text-slate-500">Location</span>
                <Combobox value={creating.place} options={placeOptions} className="h-9 w-full" data-testid="new-doc-place"
                  onValueChange={(v) => v && setCreating({ ...creating, place: v, parent_id: "" })} />
              </label>
              <label className="block space-y-1"><span className="text-xs text-slate-500">Inside folder or page (optional)</span>
                <Combobox value={creating.parent_id} className="h-9 w-full" data-testid="new-doc-parent"
                  options={[{ value: "", label: "— Top level —" }, ...docs.filter((d) => d.kind !== "file" && (d.project_id || WORKSPACE) === creating.place).map((d) => ({ value: d.doc_id, label: d.title }))]}
                  onValueChange={(v) => setCreating({ ...creating, parent_id: v || "" })} />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(null)}>Cancel</Button>
            <Button className="bg-indigo-600 hover:bg-indigo-700" onClick={create} data-testid="create-doc">Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(history)} onOpenChange={(o) => !o && setHistory(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>History</DialogTitle></DialogHeader>
          <p className="text-xs text-slate-500">The last 50 versions. Edits by one person within 10 minutes count as one version.</p>
          <ul className="max-h-96 overflow-y-auto divide-y divide-slate-100" data-testid="doc-revisions">
            {(history || []).map((r, i) => (
              <li key={r.revision_id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-slate-800">{r.title}</span>
                  <span className="text-xs text-slate-500">{fmt(r.at)} · {personName(members[r.by]) || "someone"}{i === 0 ? " · current" : ""}</span>
                </span>
                {i > 0 && <Button variant="outline" size="sm" onClick={() => restore(r)} data-testid="doc-restore">Restore</Button>}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}

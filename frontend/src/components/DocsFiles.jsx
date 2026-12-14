import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { DownloadSimple, Trash, MagnifyingGlass } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { personName } from "@/lib/tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { FileIcon, fileKind, fmtSize, openAttachment } from "@/components/TaskAttachments";

const TYPES = [
  { value: "", label: "All types" }, { value: "pdf", label: "PDF" }, { value: "word", label: "Word" },
  { value: "excel", label: "Excel" }, { value: "slides", label: "Slides" }, { value: "image", label: "Image" },
  { value: "archive", label: "Archive" }, { value: "other", label: "Other" },
];
const SOURCES = [
  { value: "", label: "All sources" }, { value: "file", label: "Uploaded to Docs" },
  { value: "page", label: "On doc pages" }, { value: "task", label: "On tasks" },
];
const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

// Every file the user can see, wherever it was uploaded: Docs, doc pages or tasks.
export default function DocsFiles({ projects, members, projectFilter, onChanged }) {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const base = `/orgs/${currentOrg.org_id}`;
  const canEdit = currentOrg?.role !== "guest";
  const isAdmin = ["owner", "admin"].includes(currentOrg?.role);
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [project, setProject] = useState(projectFilter || "");
  const [type, setType] = useState("");
  const [source, setSource] = useState("");

  const load = useCallback(() => api.get(`${base}/files`).then(({ data }) => setRows(data)), [base]);
  useEffect(() => { load(); }, [load]);

  const projectMap = Object.fromEntries(projects.map((p) => [p.project_id, p]));
  const shown = useMemo(() => (rows || []).filter((f) =>
    (!q || f.filename.toLowerCase().includes(q.toLowerCase()))
    && (!project || (project === "__workspace__" ? !f.project_id : f.project_id === project))
    && (!type || fileKind(f.content_type, f.filename) === type)
    && (!source || f.source.type === source)), [rows, q, project, type, source]);

  const remove = async (f) => {
    if (!window.confirm(`Delete ${f.filename}?${f.source.type === "task" ? " It is removed from the task too." : ""}`)) return;
    try {
      // A file uploaded to Docs is an item of its own: delete the item, not just its bytes.
      await api.delete(f.source.type === "file" ? `${base}/docs/${f.source.id}` : f.url);
      toast.success("File deleted");
      load();
      onChanged?.();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Could not delete");
    }
  };

  const sourceCell = (f) => {
    const s = f.source;
    if (s.type === "task") return <Link to={`/tasks?task=${s.id}`} className="text-indigo-600 hover:underline">{s.key ? `${s.key} · ` : ""}{s.title}</Link>;
    if (s.type === "page") return <Link to={`/docs/${s.id}`} className="text-indigo-600 hover:underline">Page: {s.title}</Link>;
    return <Link to={`/docs/${s.id}`} className="text-slate-600 hover:underline">{s.path?.length ? s.path.join(" / ") : "Top level"}</Link>;
  };

  return (
    <div className="space-y-4" data-testid="docs-files">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-64">
          <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search file names…" className="h-9 pl-8" data-testid="files-search" />
        </div>
        <Combobox value={project} onValueChange={(v) => setProject(v || "")} className="h-9 w-48" data-testid="files-project"
          options={[{ value: "", label: "All locations" }, { value: "__workspace__", label: "Workspace" }, ...projects.map((p) => ({ value: p.project_id, label: p.name }))]} />
        <Combobox value={type} onValueChange={(v) => setType(v || "")} options={TYPES} className="h-9 w-36" data-testid="files-type" />
        <Combobox value={source} onValueChange={(v) => setSource(v || "")} options={SOURCES} className="h-9 w-44" data-testid="files-source" />
        <span className="text-xs text-slate-500 ml-auto">{shown.length} file{shown.length === 1 ? "" : "s"}</span>
      </div>

      <div className="bg-card border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">Name</th>
              <th className="text-left font-medium px-4 py-3">Source</th>
              <th className="text-left font-medium px-4 py-3">Location</th>
              <th className="text-right font-medium px-4 py-3">Size</th>
              <th className="text-left font-medium px-4 py-3">Uploaded</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((f) => (
              <tr key={f.attachment_id} className="hover:bg-slate-50/60" data-testid={`file-row-${f.attachment_id}`}>
                <td className="px-4 py-2.5 max-w-xs">
                  <button type="button" onClick={() => openAttachment(f.url, f)} className="flex items-center gap-2 min-w-0 text-left text-slate-800 hover:text-indigo-600" title={f.filename}>
                    <FileIcon contentType={f.content_type} name={f.filename} className="shrink-0" />
                    <span className="truncate">{f.filename}</span>
                  </button>
                </td>
                <td className="px-4 py-2.5 max-w-xs truncate">{sourceCell(f)}</td>
                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{f.project_id ? projectMap[f.project_id]?.name || "—" : "Workspace"}</td>
                <td className="px-4 py-2.5 text-right text-slate-600 whitespace-nowrap">{fmtSize(f.size)}</td>
                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{personName(members[f.uploaded_by])} · {fmtDate(f.created_at)}</td>
                <td className="px-4 py-2.5 whitespace-nowrap text-right">
                  <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => openAttachment(f.url, f)} aria-label={`Download ${f.filename}`}><DownloadSimple size={15} /></Button>
                  {canEdit && (f.uploaded_by === user?.user_id || isAdmin) && (
                    <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0 hover:text-red-600" onClick={() => remove(f)} aria-label={`Delete ${f.filename}`}><Trash size={15} /></Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && shown.length === 0 && <p className="p-10 text-center text-sm text-slate-500">No files match.</p>}
        {!rows && <p className="p-10 text-center text-sm text-slate-500">Loading…</p>}
      </div>
    </div>
  );
}

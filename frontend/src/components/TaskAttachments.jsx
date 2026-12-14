import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Paperclip, File, FilePdf, FileImage, FileDoc, FileXls, FilePpt, FileZip, DownloadSimple, Trash, UploadSimple } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";

export const MAX_BYTES = 25 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const INLINE_TYPES = [...IMAGE_TYPES, "application/pdf"];

// Broad file kind from a content type or file name, for icons and filters.
export function fileKind(contentType = "", name = "") {
  const ext = name.split(".").pop().toLowerCase();
  if (contentType.startsWith("image/")) return "image";
  if (contentType === "application/pdf" || ext === "pdf") return "pdf";
  if (/word|opendocument\.text|rtf/.test(contentType) || ["doc", "docx", "odt", "rtf"].includes(ext)) return "word";
  if (/sheet|excel|csv/.test(contentType) || ["xls", "xlsx", "ods", "csv"].includes(ext)) return "excel";
  if (/presentation|powerpoint/.test(contentType) || ["ppt", "pptx", "odp"].includes(ext)) return "slides";
  if (/zip|compressed|tar|rar/.test(contentType) || ["zip", "rar", "7z", "gz"].includes(ext)) return "archive";
  return "other";
}
const KIND_ICON = {
  image: [FileImage, "text-sky-500"], pdf: [FilePdf, "text-red-500"], word: [FileDoc, "text-blue-600"],
  excel: [FileXls, "text-emerald-600"], slides: [FilePpt, "text-orange-500"], archive: [FileZip, "text-amber-600"], other: [File, "text-slate-500"],
};
export function FileIcon({ contentType, name, size = 18, className = "" }) {
  const [Icon, color] = KIND_ICON[fileKind(contentType, name)];
  return <Icon size={size} className={`${color} ${className}`} />;
}

// Open an image or PDF in a new tab; download anything else. `url` is the API path of the file.
export async function openAttachment(url, a) {
  const { data } = await api.get(url, { responseType: "blob" });
  const inline = INLINE_TYPES.includes(a.content_type);
  const href = URL.createObjectURL(inline ? new Blob([data], { type: a.content_type }) : data);
  if (inline) {
    window.open(href, "_blank", "noopener");
  } else {
    const link = document.createElement("a");
    link.href = href; link.download = a.filename;
    link.click();
  }
  setTimeout(() => URL.revokeObjectURL(href), 60000);
}

export const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

// Image preview fetched with the user's credentials (an <img src> to the API would not send the token).
export function Thumb({ url }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let objectUrl;
    api.get(url, { responseType: "blob" }).then(({ data }) => { objectUrl = URL.createObjectURL(data); setSrc(objectUrl); }).catch(() => {});
    return () => objectUrl && URL.revokeObjectURL(objectUrl);
  }, [url]);
  return src ? <img src={src} alt="" className="h-10 w-10 rounded object-cover border border-slate-200" />
    : <span className="h-10 w-10 rounded bg-slate-100 inline-flex items-center justify-center"><FileImage size={18} className="text-slate-400" /></span>;
}

// Files of a task, or of any other owner whose attachments API lives at `base` (e.g. a doc).
export default function TaskAttachments({ taskId, base: basePath, members, canEdit, onChanged }) {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [uploading, setUploading] = useState(null); // { name, pct }
  const [dragOver, setDragOver] = useState(false);
  const input = useRef(null);
  const base = basePath || `/orgs/${currentOrg.org_id}/tasks/${taskId}/attachments`;
  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const isAdmin = ["owner", "admin"].includes(currentOrg?.role);

  const load = useCallback(async () => {
    const { data } = await api.get(base);
    setItems(data);
  }, [base]);
  useEffect(() => { load(); }, [load]);

  const upload = async (files) => {
    for (const f of files) {
      if (f.size > MAX_BYTES) { toast.error(`${f.name} is larger than 25 MB`); continue; }
      const body = new FormData();
      body.append("file", f);
      setUploading({ name: f.name, pct: 0 });
      try {
        await api.post(base, body, { onUploadProgress: (e) => setUploading({ name: f.name, pct: e.total ? Math.round((e.loaded / e.total) * 100) : 0 }) });
      } catch (e) {
        toast.error(formatApiErrorDetail(e.response?.data?.detail) || `Could not upload ${f.name}`);
      }
    }
    setUploading(null);
    load();
    onChanged?.();
  };

  const open = (a) => openAttachment(`${base}/${a.attachment_id}`, a);
  const remove = async (a) => {
    if (!window.confirm(`Delete ${a.filename}?`)) return;
    await api.delete(`${base}/${a.attachment_id}`);
    load();
    onChanged?.();
  };

  return (
    <section data-testid="detail-attachments"
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { if (!canEdit) return; e.preventDefault(); setDragOver(false); upload([...e.dataTransfer.files]); }}>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
          <Paperclip size={16} /> Attachments {items.length > 0 && <span className="font-normal text-slate-500">{items.length}</span>}
        </h3>
        {canEdit && (
          <>
            <input ref={input} type="file" multiple className="hidden" onChange={(e) => { upload([...e.target.files]); e.target.value = ""; }} data-testid="attachment-input" />
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => input.current?.click()} disabled={Boolean(uploading)}>
              <UploadSimple size={14} /> Upload
            </Button>
          </>
        )}
      </div>

      {uploading && (
        <div className="mb-2 text-xs text-slate-600">
          Uploading {uploading.name}… {uploading.pct}%
          <div className="h-1 bg-slate-100 rounded mt-1 overflow-hidden"><div className="h-full bg-indigo-600" style={{ width: `${uploading.pct}%` }} /></div>
        </div>
      )}

      {items.length > 0 ? (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
          {items.map((a) => {
            const who = memberMap[a.uploaded_by];
            return (
              <li key={a.attachment_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                {IMAGE_TYPES.includes(a.content_type) ? <Thumb url={`${base}/${a.attachment_id}`} />
                  : <span className="h-10 w-10 rounded bg-slate-100 inline-flex items-center justify-center"><FileIcon contentType={a.content_type} name={a.filename} /></span>}
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => open(a)} className="block truncate text-left text-slate-800 hover:text-indigo-600 hover:underline max-w-full" title={a.filename}>{a.filename}</button>
                  <span className="text-xs text-slate-500">{fmtSize(a.size)} · {who?.name || who?.email || "Someone"} · {fmtDate(a.created_at)}</span>
                </div>
                <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => open(a)} aria-label={`Download ${a.filename}`}><DownloadSimple size={15} /></Button>
                {canEdit && (a.uploaded_by === user?.user_id || isAdmin) && (
                  <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0 hover:text-red-600" onClick={() => remove(a)} aria-label={`Delete ${a.filename}`}><Trash size={15} /></Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : canEdit ? (
        <button type="button" onClick={() => input.current?.click()}
          className={`w-full rounded-md border-2 border-dashed px-3 py-4 text-xs text-slate-500 ${dragOver ? "border-indigo-400 bg-indigo-50" : "border-slate-200"}`}>
          Drop files here or click to upload (max 25 MB each)
        </button>
      ) : <p className="text-sm text-slate-400">No attachments.</p>}
    </section>
  );
}

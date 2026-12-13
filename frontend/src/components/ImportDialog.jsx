import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { DownloadSimple, UploadSimple } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";

const SOURCES = [
  { value: "excel", label: "Excel / CSV", accept: ".xlsx,.csv", hint: "Any sheet with a header row. Download the template for the recognised columns." },
  { value: "jira", label: "Jira", accept: ".csv", hint: "Jira: Filters › Export › Export CSV (all fields)." },
  { value: "clickup", label: "ClickUp", accept: ".csv", hint: "ClickUp: list or space › ⋯ › Export › CSV." },
  { value: "trello", label: "Trello", accept: ".json", hint: "Trello: board menu › Print, export and share › Export as JSON." },
];
const FIELD_LABELS = {
  title: "Title *", description: "Description", status: "Status", priority: "Priority", assignees: "Assignees",
  start_date: "Start date", due_date: "Due date", tags: "Tags", estimate_hours: "Estimate", sprint: "Sprint", type: "Type", parent: "Parent",
};
const NONE = "__none";
const NEW = "__new";

const download = (blob, name) => {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
};

// Import tasks from a file: choose source, file and project; check the column mapping and preview; import.
export default function ImportDialog({ open, onOpenChange, projects, onImported, defaultProjectId = "" }) {
  const { currentOrg } = useOrg();
  const [source, setSource] = useState("excel");
  const [file, setFile] = useState(null);
  const [projectId, setProjectId] = useState("");
  const [newName, setNewName] = useState("");
  const [newKey, setNewKey] = useState("");
  const [mapping, setMapping] = useState(null);
  const [statusMap, setStatusMap] = useState({});
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const base = `/orgs/${currentOrg?.org_id}/import`;
  const target = projectId === NEW ? "" : projectId;

  useEffect(() => {
    if (open) { setFile(null); setPreview(null); setResult(null); setMapping(null); setStatusMap({}); setProjectId(defaultProjectId); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const form = (extra = {}) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("source", source);
    fd.append("project_id", target);
    if (mapping) fd.append("mapping", JSON.stringify(mapping));
    fd.append("status_map", JSON.stringify(statusMap));
    Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    return fd;
  };

  // Preview again whenever the file, source, project or mapping changes.
  useEffect(() => {
    if (!file || !projectId || result) return;
    let stale = false;
    setBusy(true);
    api.post(`${base}/preview`, form())
      .then(({ data }) => { if (!stale) { setPreview(data); if (!mapping) setMapping(data.mapping); } })
      .catch((err) => { if (!stale) { setPreview(null); toast.error(formatApiErrorDetail(err.response?.data?.detail) || "Could not read the file"); } })
      .finally(() => !stale && setBusy(false));
    return () => { stale = true; };
  }, [file, source, projectId, mapping, statusMap]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`${base}/commit`, form({ new_project_name: newName, new_project_key: newKey }));
      setResult(data);
      toast.success(`${data.created} tasks imported`);
      onImported?.(data);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail) || "Import failed");
    } finally { setBusy(false); }
  };

  const template = async () => {
    const { data } = await api.get(`${base}/template`, { responseType: "blob" });
    download(data, "SprintHub-Import-Template.xlsx");
  };

  const skippedCsv = () => {
    const lines = ["row,reason", ...result.skipped.map((s) => `${s.row},"${s.reason.replace(/"/g, '""')}"`),
      ...result.warnings.map((w) => `,"${w.replace(/"/g, '""')}"`)];
    download(new Blob([lines.join("\n")], { type: "text/csv" }), "import-report.csv");
  };

  const src = SOURCES.find((s) => s.value === source);
  const columnOptions = [{ value: NONE, label: "— not imported" }, ...(preview?.columns || []).map((c) => ({ value: c, label: c }))];
  const statusOptions = (preview?.project_statuses || []).map((s) => ({ value: s.key, label: s.label }));
  const projectOptions = [...projects.map((p) => ({ value: p.project_id, label: `${p.key} · ${p.name}` })), { value: NEW, label: "+ New project" }];
  const ready = preview && preview.count > 0 && (projectId !== NEW || (newName.trim() && newKey.trim()));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="import-dialog">
        <DialogHeader>
          <DialogTitle>Import tasks</DialogTitle>
          <DialogDescription>From Excel/CSV, Jira, ClickUp or Trello. Up to 2,000 rows and 10 MB per file.</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3" data-testid="import-result">
            <p className="text-sm text-slate-700"><span className="font-semibold">{result.created}</span> tasks imported.
              {result.skipped.length > 0 && <> <span className="font-semibold">{result.skipped.length}</span> rows skipped.</>}</p>
            {(result.skipped.length > 0 || result.warnings.length > 0) && (
              <Button variant="outline" size="sm" className="gap-2" onClick={skippedCsv}><DownloadSimple size={14} /> Download report (.csv)</Button>
            )}
            <div className="flex justify-end"><Button onClick={() => onOpenChange(false)}>Done</Button></div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {SOURCES.map((s) => (
                <Button key={s.value} type="button" size="sm" variant={source === s.value ? "default" : "outline"}
                  onClick={() => { setSource(s.value); setFile(null); setPreview(null); setMapping(null); setStatusMap({}); }}
                  data-testid={`import-source-${s.value}`}>{s.label}</Button>
              ))}
            </div>
            <p className="text-xs text-slate-500">{src.hint}{" "}
              {source === "excel" && <button type="button" className="text-indigo-600 hover:underline" onClick={template} data-testid="import-template">Download template</button>}
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>File</Label>
                <label className="mt-1.5 flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-slate-300 px-3 text-sm text-slate-600 hover:border-indigo-400">
                  <UploadSimple size={14} /> <span className="truncate">{file ? file.name : `Choose ${src.accept}`}</span>
                  <input type="file" accept={src.accept} className="hidden" data-testid="import-file"
                    onChange={(e) => { setFile(e.target.files?.[0] || null); setMapping(null); setStatusMap({}); e.target.value = ""; }} />
                </label>
              </div>
              <div>
                <Label>Into project</Label>
                <Combobox className="mt-1.5" value={projectId} onValueChange={(v) => { setProjectId(v); setStatusMap({}); }}
                  options={projectOptions} placeholder="Choose a project…" data-testid="import-project" />
              </div>
            </div>
            {projectId === NEW && (
              <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <div><Label>Project name</Label><Input className="mt-1.5" value={newName} onChange={(e) => setNewName(e.target.value)} data-testid="import-new-name" /></div>
                <div><Label>Key</Label><Input className="mt-1.5 uppercase" maxLength={10} value={newKey} onChange={(e) => setNewKey(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} data-testid="import-new-key" /></div>
              </div>
            )}

            {busy && !preview && <p className="text-sm text-slate-500">Reading the file…</p>}
            {preview && (
              <>
                {source !== "trello" && (
                  <section>
                    <h3 className="text-sm font-semibold text-slate-900 mb-2">Columns</h3>
                    <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2" data-testid="import-mapping">
                      {preview.fields.map((f) => (
                        <div key={f} className="flex items-center gap-2">
                          <span className="w-24 shrink-0 text-xs text-slate-600">{FIELD_LABELS[f] || f}</span>
                          <Combobox className="h-8" value={mapping?.[f] || NONE} options={columnOptions} data-testid={`import-map-${f}`}
                            onValueChange={(v) => setMapping({ ...mapping, [f]: v === NONE ? null : v })} />
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {preview.statuses.length > 0 && (
                  <section>
                    <h3 className="text-sm font-semibold text-slate-900 mb-2">Statuses</h3>
                    <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2" data-testid="import-statuses">
                      {preview.statuses.map((s) => (
                        <div key={s.value} className="flex items-center gap-2">
                          <span className="w-24 shrink-0 truncate text-xs text-slate-600" title={s.value}>{s.value}</span>
                          <Combobox className="h-8" value={s.status} options={statusOptions}
                            onValueChange={(v) => setStatusMap({ ...statusMap, [s.value]: v })} />
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                <section>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2" data-testid="import-summary">
                    {preview.count} of {preview.total} rows will be imported{preview.skipped.length > 0 && `, ${preview.skipped.length} skipped`}
                  </h3>
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-left text-slate-500">
                        <tr><th className="px-2 py-1.5">Row</th><th className="px-2 py-1.5">Title</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5">Priority</th><th className="px-2 py-1.5">Due</th><th className="px-2 py-1.5">Tags</th></tr>
                      </thead>
                      <tbody>
                        {preview.sample.map((r) => (
                          <tr key={r.row} className="border-t border-slate-100">
                            <td className="px-2 py-1.5 text-slate-400">{r.row}</td>
                            <td className="px-2 py-1.5 text-slate-800">{r.title}</td>
                            <td className="px-2 py-1.5">{statusOptions.find((s) => s.value === r.status)?.label || r.status}</td>
                            <td className="px-2 py-1.5 capitalize">{r.priority}</td>
                            <td className="px-2 py-1.5">{r.due_date || ""}</td>
                            <td className="px-2 py-1.5">{r.tags.join(", ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {preview.count > preview.sample.length && <p className="mt-1 text-xs text-slate-400">First {preview.sample.length} rows shown.</p>}
                </section>
                {(preview.skipped.length > 0 || preview.warnings.length > 0) && (
                  <ul className="max-h-32 overflow-y-auto space-y-0.5 text-xs text-amber-700" data-testid="import-warnings">
                    {preview.skipped.map((s) => <li key={`s${s.row}`}>Row {s.row}: {s.reason}; skipped</li>)}
                    {preview.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                )}
              </>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button className="bg-indigo-600 hover:bg-indigo-700" disabled={!ready || busy} onClick={run} data-testid="import-run">
                {busy && preview ? "Working…" : `Import ${preview?.count || ""} tasks`}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

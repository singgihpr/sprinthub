import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowUp, ArrowDown, Trash, Plus } from "@phosphor-icons/react";
import { api, formatApiErrorDetail } from "@/lib/api";
import { useOrg } from "@/context/OrgContext";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { statusesOf, CATEGORY_LABEL, STATUS_COLORS } from "@/lib/tasks";

const CATEGORIES = ["todo", "active", "done"].map((c) => ({ value: c, label: CATEGORY_LABEL[c] }));
const FIELD_TYPES = [
  { value: "text", label: "Text" }, { value: "number", label: "Number" }, { value: "date", label: "Date" },
  { value: "select", label: "Dropdown" }, { value: "checkbox", label: "Checkbox" }, { value: "url", label: "Link" },
];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "x";
const uniqueKey = (base, taken) => {
  let k = base, i = 2;
  while (taken.includes(k)) k = `${base}_${i++}`;
  return k;
};
const move = (list, i, d) => {
  const next = [...list];
  [next[i], next[i + d]] = [next[i + d], next[i]];
  return next;
};

// Statuses (with their category) and custom fields of one project.
export default function ProjectWorkflow({ project, onSaved }) {
  const { currentOrg } = useOrg();
  const [statuses, setStatuses] = useState([]);
  const [fields, setFields] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStatuses(statusesOf(project).map((s) => ({ ...s })));
    setFields((project?.custom_fields || []).map((f) => ({ ...f, optionsText: (f.options || []).join(", ") })));
  }, [project]);

  const setStatus = (i, patch) => setStatuses(statuses.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const setField = (i, patch) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  // A new status starts with a color the project does not use yet.
  const freeColor = () => STATUS_COLORS.find((c) => !statuses.some((s) => s.color?.toUpperCase() === c)) || STATUS_COLORS[0];
  const addStatus = () => setStatuses([...statuses, { key: "", label: "", color: freeColor(), category: "active", isNew: true }]);
  const addField = () => setFields([...fields, { id: "", name: "", type: "text", optionsText: "", isNew: true }]);

  const save = async () => {
    // New entries get a key from their name that no other entry uses.
    const keys = statuses.filter((s) => !s.isNew).map((s) => s.key);
    const outStatuses = statuses.map((s) => {
      const key = s.isNew ? uniqueKey(slug(s.label), keys) : s.key;
      if (s.isNew) keys.push(key);
      return { key, label: s.label.trim(), color: s.color, category: s.category };
    });
    const ids = fields.filter((f) => !f.isNew).map((f) => f.id);
    const outFields = fields.map((f) => {
      const id = f.isNew ? uniqueKey(slug(f.name), ids) : f.id;
      if (f.isNew) ids.push(id);
      return {
        id, name: f.name.trim(), type: f.type,
        options: f.type === "select" ? f.optionsText.split(",").map((x) => x.trim()).filter(Boolean) : [],
      };
    });
    if (outStatuses.some((s) => !s.label) || outFields.some((f) => !f.name)) {
      toast.error("Give every status and field a name");
      return;
    }
    setBusy(true);
    try {
      await api.patch(`/orgs/${currentOrg.org_id}/projects/${project.project_id}`, { statuses: outStatuses, custom_fields: outFields });
      toast.success("Workflow saved");
      onSaved?.();
      window.dispatchEvent(new Event("data-changed"));
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Could not save");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <section>
        <h4 className="text-sm font-semibold text-slate-900">Statuses</h4>
        <p className="text-xs text-slate-500 mb-2">
          The category decides what counts as done in progress bars and analytics. Tasks in a removed status move to the first status of the same category.
        </p>
        <ul className="space-y-1.5" data-testid="workflow-statuses">
          {statuses.map((s, i) => (
            <li key={s.key || `new-${i}`} className="flex items-center gap-2">
              <input type="color" value={s.color} onChange={(e) => setStatus(i, { color: e.target.value.toUpperCase() })} className="h-8 w-8 rounded border border-slate-200 p-0.5" aria-label="Status color" />
              <Input value={s.label} onChange={(e) => setStatus(i, { label: e.target.value })} placeholder="Status name" className="h-8 flex-1" maxLength={40} />
              <Combobox value={s.category} onValueChange={(v) => setStatus(i, { category: v })} options={CATEGORIES} className="h-8 w-32" />
              <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" disabled={i === 0} onClick={() => setStatuses(move(statuses, i, -1))} aria-label="Move up"><ArrowUp size={14} /></Button>
              <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" disabled={i === statuses.length - 1} onClick={() => setStatuses(move(statuses, i, 1))} aria-label="Move down"><ArrowDown size={14} /></Button>
              <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0 hover:text-red-600" disabled={statuses.length <= 2} onClick={() => setStatuses(statuses.filter((_, j) => j !== i))} aria-label="Remove status"><Trash size={14} /></Button>
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" size="sm" className="mt-2 gap-1.5" onClick={addStatus} data-testid="workflow-add-status"><Plus size={14} /> Add status</Button>
      </section>

      <section>
        <h4 className="text-sm font-semibold text-slate-900">Custom fields</h4>
        <p className="text-xs text-slate-500 mb-2">Extra fields shown on every task of this project. Removing a field deletes its values.</p>
        <ul className="space-y-1.5" data-testid="workflow-fields">
          {fields.map((f, i) => (
            <li key={f.id || `new-${i}`} className="flex flex-wrap items-center gap-2">
              <Input value={f.name} onChange={(e) => setField(i, { name: e.target.value })} placeholder="Field name" className="h-8 flex-1 min-w-[8rem]" maxLength={60} />
              <Combobox value={f.type} onValueChange={(v) => setField(i, { type: v })} options={FIELD_TYPES} className="h-8 w-32" disabled={!f.isNew} />
              {f.type === "select" && (
                <Input value={f.optionsText} onChange={(e) => setField(i, { optionsText: e.target.value })} placeholder="Options, comma separated" className="h-8 w-full sm:w-56" />
              )}
              <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0 hover:text-red-600" onClick={() => setFields(fields.filter((_, j) => j !== i))} aria-label="Remove field"><Trash size={14} /></Button>
            </li>
          ))}
          {fields.length === 0 && <li className="text-xs text-slate-400">No custom fields yet.</li>}
        </ul>
        <Button type="button" variant="outline" size="sm" className="mt-2 gap-1.5" onClick={addField} data-testid="workflow-add-field"><Plus size={14} /> Add field</Button>
      </section>

      <div className="flex justify-end">
        <Button className="bg-indigo-600 hover:bg-indigo-700" onClick={save} disabled={busy} data-testid="workflow-save">Save workflow</Button>
      </div>
    </div>
  );
}

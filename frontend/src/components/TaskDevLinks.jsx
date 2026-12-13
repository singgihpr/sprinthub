import React, { useEffect, useState } from "react";
import { GitBranch, GitCommit, GitPullRequest } from "@phosphor-icons/react";
import { api } from "@/lib/api";

const ICON = { commit: GitCommit, branch: GitBranch, pr: GitPullRequest };
const STATE = { open: "bg-emerald-50 text-emerald-700", merged: "bg-violet-50 text-violet-700", closed: "bg-slate-100 text-slate-600" };

// Commits, branches and pull/merge requests that mention the task (from the GitHub/GitLab webhooks).
export default function TaskDevLinks({ orgId, taskId }) {
  const [links, setLinks] = useState([]);
  useEffect(() => {
    api.get(`/orgs/${orgId}/tasks/${taskId}/links`).then(({ data }) => setLinks(data)).catch(() => setLinks([]));
  }, [orgId, taskId]);
  if (!links.length) return null;
  return (
    <section data-testid="detail-development">
      <h3 className="text-sm font-semibold text-slate-900 mb-2">Development</h3>
      <ul className="space-y-1.5 text-sm">
        {links.map((l) => {
          const Icon = ICON[l.kind] || GitCommit;
          return (
            <li key={l.url} className="flex items-center gap-2 min-w-0">
              <Icon size={15} className="shrink-0 text-slate-400" />
              <a href={l.url} target="_blank" rel="noreferrer noopener" className="truncate text-indigo-600 hover:underline">
                {l.kind === "pr" ? `#${l.ref} ` : l.kind === "commit" ? `${l.ref.slice(0, 7)} ` : ""}{l.title || l.ref}
              </a>
              {l.kind !== "commit" && l.state && <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${STATE[l.state] || STATE.closed}`}>{l.state}</span>}
              <span className="ml-auto shrink-0 text-xs text-slate-400">{l.repo}{l.author ? ` · ${l.author}` : ""}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

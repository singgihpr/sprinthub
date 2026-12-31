import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, DownloadSimple, MagnifyingGlass } from "@phosphor-icons/react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { useOrg } from "@/context/OrgContext";
import { useAuth } from "@/context/AuthContext";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { SHORTCUTS } from "@/components/AppShell";
import { GUIDE } from "@/content/guide";
import { RELEASES, RELEASE_SEEN_KEY, LATEST_VERSION } from "@/content/releases";

const TYPE = {
  new: ["Baru", "bg-emerald-50 text-emerald-700"],
  improved: ["Ditingkatkan", "bg-indigo-50 text-indigo-700"],
  fixed: ["Perbaikan", "bg-amber-50 text-amber-700"],
};

// User guide and release notes. ?tab=releases opens the notes.
export default function Help() {
  const { currentOrg } = useOrg();
  const role = currentOrg?.role;
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "releases" ? "releases" : "guide";
  const [query, setQuery] = useState("");
  const [downloading, setDownloading] = useState(false);

  // The workbook comes from the backend (auth header), so fetch it and save the blob.
  const downloadScenarios = async () => {
    setDownloading(true);
    try {
      const { data } = await api.get(`/orgs/${currentOrg.org_id}/docs/test-scenarios`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      const a = Object.assign(document.createElement("a"), { href: url, download: "SprintHub-Test-Scenarios.xlsx" });
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Could not download the test scenarios");
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    if (tab !== "releases") return;
    localStorage.setItem(RELEASE_SEEN_KEY, LATEST_VERSION);
    window.dispatchEvent(new Event("release-seen"));
  }, [tab]);

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GUIDE.filter((s) => (!s.roles || s.roles.includes(role)) && (!s.superadmin || user?.is_superadmin)).filter((s) => !q
      || [s.title, s.intro, ...s.steps, ...(s.tips || [])].join(" ").toLowerCase().includes(q));
  }, [role, query, user]);

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Bantuan</div>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Help</h1>
          <p className="text-sm text-slate-500 mt-2">Panduan setiap menu dan catatan rilis SprintHub v{LATEST_VERSION}.</p>
        </div>
        {role && role !== "guest" && (
          <Button variant="outline" className="gap-2" disabled={downloading} onClick={downloadScenarios} data-testid="download-test-scenarios">
            <DownloadSimple size={16} /> Download test skenario (.xlsx)
          </Button>
        )}
      </div>

      <Tabs value={tab} onValueChange={(v) => setParams(v === "releases" ? { tab: v } : {})}>
        <TabsList className="bg-card border border-slate-200 h-10 p-1">
          <TabsTrigger value="guide" data-testid="help-tab-guide" className="data-[state=active]:bg-indigo-600 data-[state=active]:text-white">Panduan</TabsTrigger>
          <TabsTrigger value="releases" data-testid="help-tab-releases" className="data-[state=active]:bg-indigo-600 data-[state=active]:text-white">Release notes</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "guide" ? (
        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <nav className="lg:sticky lg:top-4 self-start space-y-3" aria-label="Daftar isi">
            <div className="relative">
              <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari di panduan…" className="pl-9 h-10" data-testid="help-search" />
            </div>
            <ul className="space-y-0.5 text-sm">
              {sections.map((s) => (
                <li key={s.id}><a href={`#${s.id}`} className="block rounded px-2 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900">{s.title}</a></li>
              ))}
            </ul>
          </nav>
          <div className="space-y-4">
            {sections.length === 0 && <p className="text-sm text-slate-500">Tidak ada bagian yang cocok dengan “{query}”.</p>}
            {sections.map((s) => (
              <section key={s.id} id={s.id} className="scroll-mt-4 bg-card border border-slate-200 rounded-lg p-5 md:p-6" data-testid={`guide-${s.id}`}>
                <div className="flex items-start justify-between gap-4">
                  <h2 className="font-display text-xl font-semibold text-slate-900">{s.title}</h2>
                  {s.path && (
                    <Link to={s.path} className="shrink-0 inline-flex items-center gap-1 text-sm text-indigo-600 hover:underline" data-testid={`guide-open-${s.id}`}>
                      Buka halaman <ArrowRight size={14} />
                    </Link>
                  )}
                </div>
                <p className="text-sm text-slate-600 mt-1.5">{s.intro}</p>
                <ol className="mt-4 space-y-2 text-sm text-slate-700 list-decimal pl-5 marker:text-slate-400">
                  {s.steps.map((x) => <li key={x}>{x}</li>)}
                </ol>
                {s.shortcuts && (
                  <dl className="mt-4 grid gap-x-6 sm:grid-cols-2 text-sm">
                    {SHORTCUTS.map(([keys, what]) => (
                      <div key={keys} className="flex items-center justify-between gap-3 border-b border-slate-100 py-1.5">
                        <dt className="text-slate-600">{what}</dt>
                        <dd><kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-700">{keys}</kbd></dd>
                      </div>
                    ))}
                  </dl>
                )}
                {s.tips?.length > 0 && (
                  <ul className="mt-4 space-y-1.5 rounded-md bg-indigo-50/60 px-4 py-3 text-sm text-slate-700">
                    {s.tips.map((x) => <li key={x}>💡 {x}</li>)}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>
      ) : (
        <ol className="relative space-y-6 border-l border-slate-200 ml-2" data-testid="release-notes">
          {RELEASES.map((r, i) => (
            <li key={r.version} className="ml-6" data-testid={`release-${r.version}`}>
              <span className={`absolute -left-[7px] mt-1.5 h-3.5 w-3.5 rounded-full border-2 border-card ${i === 0 ? "bg-indigo-600" : "bg-slate-300"}`} />
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="font-display text-lg font-semibold text-slate-900">v{r.version} · {r.title}</h2>
                <span className="text-xs text-slate-500">{r.date}</span>
                {i === 0 && <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">Terbaru</span>}
              </div>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
                {r.items.map(([type, text]) => (
                  <li key={text} className="flex items-start gap-2">
                    <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${TYPE[type][1]}`}>{TYPE[type][0]}</span>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

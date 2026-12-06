"use client";

// Repository page (Step 10): the repo card plus what the last analysis stored. Read only; links open on GitHub.
// Calm dark look: glass repo card, three tiles for the analysed commit, lists in the flat glass (no blur).

import { useEffect, useState } from "react";
import { ApiError, getRepoSnapshot, type RepoSnapshot } from "@/lib/api";
import { ErrorBanner, IdTag, SectionTitle, StatusLight, errorText, type BadgeTone } from "@/components/ui";
import RepoCard, { timeAgo } from "./RepoCard";

const LINK = "text-accent hover:underline";
const CARD = "glass-flat px-3 pt-[18px] pb-2";
const ROW = "rounded-[10px] px-4 transition-colors hover:bg-white/[0.08]";

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <div className="glass min-w-0 px-5 py-[18px]">
      <div className="text-[30px] leading-tight font-semibold text-ink tabular-nums">{value}</div>
      <div className="mt-0.5 text-sm text-muted">{label}</div>
    </div>
  );
}

function pullTone(merged: boolean, state: string): BadgeTone {
  if (merged) return "stage";
  return state === "open" ? "success" : "neutral";
}

export default function RepositoryView({
  projectId,
  header,
}: {
  projectId: string;
  header?: (actions: React.ReactNode) => React.ReactNode;
}) {
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ data?: RepoSnapshot | null; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRepoSnapshot(projectId)
      .then((data) => !cancelled && setResult({ data }))
      .catch((err) => {
        if (cancelled) return;
        // 409: no repository connected yet; the card above says what to do
        setResult(err instanceof ApiError && err.status === 409 ? { data: null } : { error: errorText(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, reload]);

  const snapshot = result?.data;
  return (
    <>
      {/* Renders the page header (with Analyze) and the card; the header keeps its own margins */}
      <RepoCard projectId={projectId} onAnalyzed={() => setReload((n) => n + 1)} header={header} />
      <div className="mt-[22px] space-y-[22px] empty:hidden">
        {result?.error && <ErrorBanner message={`Could not load the analysis: ${result.error}`} />}
        {snapshot && !snapshot.commit_sha && (
          <p className="glass-flat px-6 py-5 text-sm text-ink-2">Not analysed yet. Press Analyze above.</p>
        )}
        {snapshot?.commit_sha && (
          <>
            <div className="grid gap-3.5 sm:grid-cols-3">
              <Tile value={snapshot.file_count} label="Files" />
              <Tile value={snapshot.python_files} label="Python files" />
              <Tile value={snapshot.test_functions} label="Tests" />
            </div>
            <p className="-mt-2 text-sm text-muted">
              At commit <IdTag>{snapshot.commit_sha.slice(0, 7)}</IdTag>: {snapshot.file_count} files,{" "}
              {snapshot.python_files} Python files, {snapshot.test_functions} tests.
              {snapshot.truncated &&
                " Some files were skipped (installed packages, build folders or very large files)."}
            </p>
            <div className="grid items-start gap-[18px] lg:grid-cols-2">
              <section aria-label="Python files" className={CARD}>
                <SectionTitle className="mb-1.5 px-4" note={`(${snapshot.python.length})`}>
                  Python files
                </SectionTitle>
                <ul className="max-h-96 overflow-y-auto">
                  {snapshot.python.map((f) => (
                    <li key={f.path} className={`${ROW} flex items-center gap-2 py-2`}>
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noreferrer"
                        className={`${LINK} min-w-0 flex-1 break-all font-mono text-[13px]`}
                      >
                        {f.path}
                      </a>
                      {f.kind === "test" && (
                        <span className="shrink-0 text-[13px] text-muted">
                          {f.tests} test{f.tests === 1 ? "" : "s"}
                        </span>
                      )}
                      {f.parse_error && (
                        <span className="shrink-0" title={f.parse_error}>
                          <StatusLight tone="warning">could not parse</StatusLight>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
              <section aria-label="Pull requests" className={CARD}>
                <SectionTitle className="mb-1.5 px-4" note={`(${snapshot.pulls.length})`}>
                  Pull requests
                </SectionTitle>
                {snapshot.pulls.length === 0 ? (
                  <p className="px-4 pt-1 pb-3 text-sm text-ink-2">None.</p>
                ) : (
                  <ul>
                    {snapshot.pulls.map((p) => (
                      <li key={p.number} className={`${ROW} flex flex-wrap items-center gap-x-2.5 gap-y-1 py-3`}>
                        <a href={p.url} target="_blank" rel="noreferrer" className="hover:underline">
                          <IdTag className="text-accent">#{p.number}</IdTag>
                        </a>
                        <span className="min-w-0 flex-1 text-[15px] text-ink">{p.title}</span>
                        <StatusLight tone={pullTone(p.merged, p.state)} className="capitalize">
                          {p.merged ? "merged" : p.state}
                        </StatusLight>
                        <span className="font-mono text-xs text-muted">{p.head_ref}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
            <section aria-label="Recent commits" className={CARD}>
              <SectionTitle className="mb-1.5 px-4" note={`(${snapshot.commits.length})`}>
                Recent commits
              </SectionTitle>
              <ul>
                {snapshot.commits.map((c) => (
                  <li key={c.sha} className={`${ROW} py-3`}>
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <a href={c.url} target="_blank" rel="noreferrer" className="hover:underline">
                        <IdTag className="text-accent">{c.sha.slice(0, 7)}</IdTag>
                      </a>
                      <span className="text-[15px] text-ink">{c.title}</span>
                      <span className="text-[13px] text-muted">
                        {c.author} · {timeAgo(c.committed_at)}
                      </span>
                    </div>
                    <p className="mt-1 break-all font-mono text-xs text-muted">
                      {c.files_fetched ? c.files.join(", ") || "No files" : "Changed files not read yet"}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </>
  );
}

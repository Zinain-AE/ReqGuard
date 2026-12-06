"use client";

// Traceability page (Step 10): approved requirements × code × tests. Links found by the requirement ID count at
// once; AI suggestions (dashed) count only once confirmed. Rows without a counted test link are highlighted.
// Layout from docs/design/Traceability.html: the selected requirement as a 3D stack, coverage tiles, the table.

import Link from "next/link";
import { useEffect, useState } from "react";
import { ToastStack, useToasts } from "@/components/Toast";
import {
  ErrorBanner,
  NoticeBanner,
  PageHeader,
  Skeleton,
  errorText,
  ghostButton,
  inputClass,
  primaryButton,
} from "@/components/ui";
import {
  COVERAGE_LABELS,
  COVERAGE_LEVELS,
  confirmLink,
  getTrace,
  recoverLinks,
  rejectLink,
  traceExportUrl,
  type Coverage,
  type TraceFilters,
  type TraceMatrix,
  type TraceRow as Row,
} from "@/lib/api";
import AddLinkDialog from "./AddLinkDialog";
import { COVERAGE_TEXT } from "./LinkChip";
import TraceRow, { TRACE_GRID, type LinkActions } from "./TraceRow";
import TraceStack from "./TraceStack";

export default function TraceabilityView({ projectId }: { projectId: string }) {
  const [filters, setFilters] = useState<TraceFilters>({ module: "", coverage: "", link_type: "", pending: false });
  const [result, setResult] = useState<{ data?: TraceMatrix; error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [working, setWorking] = useState<string | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [adding, setAdding] = useState<Row | null>(null);
  // The requirement shown in the 3D stack; the first row until one is clicked
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    getTrace(projectId, filters)
      .then((data) => !cancelled && setResult({ data }))
      .catch((err) => !cancelled && setResult({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [projectId, filters, reload]);

  async function act(label: string, action: () => Promise<void>) {
    if (working) return;
    setWorking(label);
    try {
      await action();
      setReload((n) => n + 1);
    } catch (err) {
      show("error", errorText(err));
    } finally {
      setWorking(null);
    }
  }

  const recover = () =>
    act("recover", async () => {
      const res = await recoverLinks(projectId);
      setNotices(res.notices);
      show(
        "info",
        `${res.explicit_added} ID link(s) and ${res.suggested_added} AI suggestion(s) added` +
          (res.dismissed ? `; the AI turned down ${res.dismissed}.` : "."),
      );
    });

  const actions: LinkActions = {
    confirm: (link) => void act(`link-${link.id}`, async () => void (await confirmLink(projectId, link.id))),
    reject: (link) => void act(`link-${link.id}`, async () => void (await rejectLink(projectId, link.id))),
    add: (row) => setAdding(row),
  };

  const matrix = result?.data;
  const busy = working !== null;
  const analysed = Boolean(matrix?.repo?.head_sha);
  const setCoverage = (coverage: Coverage | "") => setFilters((f) => ({ ...f, coverage }));
  const selectedRow = matrix?.rows.find((r) => r.requirement.id === selectedId) ?? matrix?.rows[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={["Project", "Trace", "Traceability"]}
        title="Traceability"
        description="Each approved requirement linked to its code and tests on GitHub."
        actions={
          <>
            <a href={traceExportUrl(projectId)} download className={ghostButton}>
              Export CSV
            </a>
            <button type="button" onClick={() => void recover()} disabled={busy || !analysed} className={primaryButton}>
              {working === "recover" ? "Finding links…" : "Find links again"}
            </button>
          </>
        }
      />

      {result?.error && <ErrorBanner message={`Could not load the traceability matrix: ${result.error}`} />}
      {!result && (
        <>
          <div className="glass h-[380px] px-8 py-[26px]">
            <Skeleton width={160} height={16} />
            <Skeleton className="mt-4" width={260} height={28} />
            <Skeleton className="mt-3" width={220} height={16} />
          </div>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-5">
            {[0, 1, 2, 3, 4].map((n) => (
              <Skeleton key={n} height={78} className="rounded-[14px]!" />
            ))}
          </div>
        </>
      )}

      {matrix && (
        <>
          {!matrix.repo ? (
            <NoticeBanner message="No GitHub repository yet. Connect one on the project page or the Repository page, then press Analyze." />
          ) : !analysed ? (
            <NoticeBanner message={`${matrix.repo.full_name} is connected but not analysed yet. Press Analyze on the Repository page.`} />
          ) : null}
          {notices.map((n) => (
            <NoticeBanner key={n} message={n} />
          ))}

          {selectedRow && <TraceStack row={selectedRow} />}

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-5" role="group" aria-label="Filter by coverage">
            {COVERAGE_LEVELS.map((level) => {
              const on = filters.coverage === level;
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => setCoverage(on ? "" : level)}
                  aria-pressed={on}
                  className={`glass px-[18px] py-4 text-left transition-colors ${
                    on ? "border-[rgba(220,224,232,.55)]! bg-white/[0.12]!" : "hover:border-[rgba(220,224,232,.35)]!"
                  }`}
                >
                  <div className={`text-[30px] font-semibold tabular-nums ${COVERAGE_TEXT[level]}`}>
                    {matrix.summary.counts[level]}
                  </div>
                  <div className="mt-0.5 text-sm text-muted">{COVERAGE_LABELS[level]}</div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by module"
              value={filters.module}
              onChange={(e) => setFilters((f) => ({ ...f, module: e.target.value }))}
              className={`${inputClass} w-auto`}
            >
              <option value="">All modules</option>
              {matrix.modules.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by coverage"
              value={filters.coverage}
              onChange={(e) => setCoverage(e.target.value as Coverage | "")}
              className={`${inputClass} w-auto`}
            >
              <option value="">All coverage</option>
              {COVERAGE_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {COVERAGE_LABELS[level]}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by link type"
              value={filters.link_type}
              onChange={(e) => setFilters((f) => ({ ...f, link_type: e.target.value as TraceFilters["link_type"] }))}
              className={`${inputClass} w-auto`}
            >
              <option value="">Any links</option>
              <option value="implements">Has code links</option>
              <option value="verifies">Has test links</option>
            </select>
            <label
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-sm transition-colors ${
                filters.pending
                  ? "border-transparent bg-white/[0.14] text-[#F3F5FA]"
                  : "border-[rgba(220,224,232,.18)] text-ink-2 hover:bg-white/[0.06]"
              }`}
            >
              <input
                type="checkbox"
                checked={Boolean(filters.pending)}
                onChange={(e) => setFilters((f) => ({ ...f, pending: e.target.checked }))}
                className="size-4 accent-trace"
              />
              AI suggestions to review <span className="tabular-nums">{matrix.summary.pending}</span>
            </label>
          </div>
          <p className="-mt-3 max-w-4xl text-xs text-muted">
            Solid links count toward coverage: the requirement ID was found next to the code, or a person confirmed or
            added the link. Dashed links are AI suggestions from similar wording; they count once you confirm them.
            Rejected links are never suggested again. Coverage shows what is linked; it does not show the release is safe.
          </p>

          {matrix.summary.total === 0 ? (
            <p className="glass-flat px-6 py-5 text-sm text-ink-2">
              No approved requirements yet. Approve requirements on the{" "}
              <Link href="/requirements" className="font-medium text-accent hover:underline">
                Requirements
              </Link>{" "}
              page; only approved requirements get trace links.
            </p>
          ) : matrix.rows.length === 0 ? (
            <p className="glass-flat px-6 py-5 text-sm text-ink-2">Nothing matches these filters.</p>
          ) : (
            // No backdrop blur: the table can be long
            <section aria-label="Trace links" className="glass-flat overflow-x-auto p-2.5">
              <div className="min-w-[56rem]">
                <div className={`${TRACE_GRID} px-4 py-2.5 text-[13px] text-muted`}>
                  <span>Requirement</span>
                  <span>Coverage</span>
                  <span>Code (files, commits, PRs)</span>
                  <span>Tests</span>
                  <span className="sr-only">Add a link</span>
                </div>
                <ul>
                  {matrix.rows.map((row, i) => (
                    <TraceRow
                      key={row.requirement.id}
                      row={row}
                      index={i}
                      busy={busy}
                      actions={actions}
                      selected={row.requirement.id === selectedRow?.requirement.id}
                      onSelect={() => setSelectedId(row.requirement.id)}
                    />
                  ))}
                </ul>
              </div>
            </section>
          )}
        </>
      )}

      {adding && (
        <AddLinkDialog
          projectId={projectId}
          requirement={adding.requirement}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            show("info", `Link added to ${adding.requirement.code}.`);
            setReload((n) => n + 1);
          }}
        />
      )}
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

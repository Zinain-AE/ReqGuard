"use client";

// Reports page (Step 12, FR-17/FR-18): generate a release readiness report for the current change detection run or
// a chosen commit range, read it (verdict at the top), export it, post it to a pull request, and open past reports.
// ?report=ID opens one report (the link in the pull request comment).

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { commitLabel } from "@/components/analysis/AnalysisView";
import { ToastStack, useToasts } from "@/components/Toast";
import { ErrorBanner, NoticeBanner, errorText, inputClass, primaryButton } from "@/components/ui";
import {
  generateReport,
  getAnalysisSnapshots,
  getReport,
  listReports,
  reportPullRequest,
  type AnalysisSnapshots,
  type ReleaseReport,
  type ReportListItem,
} from "@/lib/api";
import ReportView from "./ReportView";
import { CiKeyPanel, PastReports, PullRequestPanel } from "./SidePanels";

export default function ReportsView({ projectId }: { projectId: string }) {
  const router = useRouter();
  // Read once: later changes to ?report= come from this page itself
  const params = useSearchParams();
  const [requested] = useState(() => Number(params.get("report")) || null);
  const [overview, setOverview] = useState<AnalysisSnapshots | null>(null);
  const [reports, setReports] = useState<ReportListItem[] | null>(null);
  const [report, setReport] = useState<ReleaseReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [base, setBase] = useState("");
  const [head, setHead] = useState("");
  const [working, setWorking] = useState<string | null>(null);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    Promise.all([getAnalysisSnapshots(projectId), listReports(projectId)])
      .then(async ([analysis, list]) => {
        if (cancelled) return;
        setOverview(analysis);
        setReports(list);
        const id = requested ?? list[0]?.id;
        if (id) {
          const first = await getReport(projectId, id).catch(() => null);
          if (!cancelled) setReport(first);
          if (!first && requested && !cancelled) setLoadError(`Report #${requested} was not found in this project.`);
        }
      })
      .catch((err) => !cancelled && setLoadError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [projectId, requested]);

  function remember(next: ReleaseReport) {
    setReport(next);
    setReports((list) => [
      {
        id: next.id,
        created_at: next.created_at,
        trigger: next.trigger,
        verdict: next.verdict,
        verdict_label: next.verdict_label,
        base_sha: next.content.range.base_sha,
        head_sha: next.content.range.head_sha,
        pr_number: next.content.range.pr_number,
        open_high: next.content.summary.findings.open.high ?? 0,
        open_medium: next.content.summary.findings.open.medium ?? 0,
        requirement_high: next.content.summary.requirement_findings?.open.high ?? null,
        approved: next.content.summary.requirements.approved,
      },
      ...(list ?? []).filter((r) => r.id !== next.id),
    ]);
    router.replace(`/reports?report=${next.id}`, { scroll: false });
  }

  async function generate() {
    if (working) return;
    setWorking("generate");
    try {
      const next = await generateReport(projectId, base || null, head || null);
      remember(next);
      show("info", `Report #${next.id}: ${next.verdict_label}.`);
    } catch (err) {
      show("error", errorText(err));
    } finally {
      setWorking(null);
    }
  }

  async function open(id: number) {
    if (working || id === report?.id) return;
    setWorking("open");
    try {
      setReport(await getReport(projectId, id));
      router.replace(`/reports?report=${id}`, { scroll: false });
    } catch (err) {
      show("error", errorText(err));
    } finally {
      setWorking(null);
    }
  }

  async function postToPr(prNumber: number) {
    setWorking("pr");
    try {
      const result = await reportPullRequest(projectId, prNumber);
      remember(result.report);
      return result;
    } finally {
      setWorking(null);
    }
  }

  if (loadError && !overview) return <ErrorBanner message={`Could not load the reports: ${loadError}`} />;
  if (!overview || !reports) return <p className="text-sm text-ink-2">Loading…</p>;

  const repo = overview.repo;
  const snapshots = overview.snapshots;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-panel p-3">
        {snapshots.length > 0 ? (
          <>
            <div className="min-w-56 flex-1">
              <label htmlFor="report-base" className="mb-1 block text-xs font-medium text-ink-2">
                Compare (base)
              </label>
              <select id="report-base" value={base} onChange={(e) => setBase(e.target.value)} className={inputClass}>
                <option value="">{head ? "Previous analysis" : "Current comparison"}</option>
                {snapshots
                  .filter((c) => c.sha !== head)
                  .map((c) => (
                    <option key={c.sha} value={c.sha}>
                      {commitLabel(c)}
                    </option>
                  ))}
              </select>
            </div>
            <div className="min-w-56 flex-1">
              <label htmlFor="report-head" className="mb-1 block text-xs font-medium text-ink-2">
                With (head)
              </label>
              <select id="report-head" value={head} onChange={(e) => setHead(e.target.value)} className={inputClass}>
                <option value="">{base ? "Analysed head" : "Current comparison"}</option>
                {snapshots.map((c) => (
                  <option key={c.sha} value={c.sha}>
                    {commitLabel(c)}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <p className="min-w-56 flex-1 text-sm text-ink-2">
            {repo
              ? `${repo.full_name} is not analysed yet, so the report covers requirements only.`
              : "No GitHub repository connected, so the report covers requirements only."}
          </p>
        )}
        <button type="button" onClick={() => void generate()} disabled={working !== null} className={primaryButton}>
          {working === "generate" ? "Generating…" : "Generate report"}
        </button>
      </div>
      <p className="-mt-4 max-w-4xl text-xs text-ink-2">
        The verdict comes from fixed rules over the stored requirements, trace links and findings. It is not proof
        that a release is safe. Each report is kept as it was generated.
      </p>

      {loadError && <NoticeBanner message={loadError} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          {report ? (
            <ReportView projectId={projectId} report={report} />
          ) : (
            <p className="rounded-md border border-dashed border-line-strong bg-panel px-4 py-3.5 text-sm text-ink-2">
              No report yet. Press Generate report.
            </p>
          )}
        </div>
        <aside className="space-y-6">
          <PastReports reports={reports} selected={report?.id ?? null} onSelect={(id) => void open(id)} />
          {repo && (
            <PullRequestPanel
              disabled={working !== null}
              tokenConfigured={repo.token_configured}
              onPost={postToPr}
            />
          )}
          {repo && <CiKeyPanel projectId={projectId} />}
        </aside>
      </div>
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

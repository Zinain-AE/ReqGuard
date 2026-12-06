"use client";

// Reports page (Step 12, FR-17/FR-18): generate a release readiness report for the current change detection run or
// a chosen commit range, read it (verdict at the top), export it, post it to a pull request, and open past reports.
// ?report=ID opens one report (the link in the pull request comment).
// Layout from docs/design/Reports.html: header actions, verdict card, tiles, Top findings beside Past reports.

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { commitLabel } from "@/components/analysis/AnalysisView";
import { ToastStack, useToasts } from "@/components/Toast";
import Modal from "@/components/Modal";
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
  generateReport,
  getAnalysisSnapshots,
  getReport,
  listReports,
  reportExportUrl,
  reportPullRequest,
  type AnalysisSnapshots,
  type ReleaseReport,
  type ReportListItem,
} from "@/lib/api";
import ReportView, { ReportRange } from "./ReportView";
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
  const [posting, setPosting] = useState(false);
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

  const header = (
    <PageHeader
      crumbs={["Project", "Trace", "Reports"]}
      title="Release readiness"
      description={
        report ? (
          <ReportRange report={report} />
        ) : (
          "What is approved, linked and tested, and which possible problems still need a check."
        )
      }
      actions={
        <>
          {report ? (
            <a href={reportExportUrl(projectId, report.id, "pdf")} download className={ghostButton}>
              Export PDF
            </a>
          ) : (
            <button type="button" disabled className={ghostButton}>
              Export PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => setPosting(true)}
            disabled={working !== null || !overview?.repo}
            title={overview && !overview.repo ? "Connect a GitHub repository first" : undefined}
            className={ghostButton}
          >
            Post to PR
          </button>
          <button
            type="button"
            onClick={() => void generate()}
            disabled={working !== null || !overview}
            className={primaryButton}
          >
            {working === "generate" ? "Generating…" : "Generate report"}
          </button>
        </>
      }
    />
  );

  if (loadError && !overview) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorBanner message={`Could not load the reports: ${loadError}`} />
      </div>
    );
  }
  if (!overview || !reports) {
    return (
      <div className="space-y-6">
        {header}
        <Skeleton height={130} className="rounded-[14px]!" />
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((n) => (
            <Skeleton key={n} height={96} className="rounded-[14px]!" />
          ))}
        </div>
      </div>
    );
  }

  const repo = overview.repo;
  const snapshots = overview.snapshots;
  const selectClass = `${inputClass} w-auto max-w-[22rem] py-1.5`;

  const aside = (
    <>
      <PastReports reports={reports} selected={report?.id ?? null} onSelect={(id) => void open(id)} />
      {repo && <CiKeyPanel projectId={projectId} />}
    </>
  );

  return (
    <div className="space-y-6">
      {header}

      <div className="-mt-2 flex flex-wrap items-center gap-2.5 text-sm text-muted">
        {snapshots.length > 0 ? (
          <>
            <span>Range for a new report</span>
            <label htmlFor="report-base" className="sr-only">
              Compare (base)
            </label>
            <select id="report-base" value={base} onChange={(e) => setBase(e.target.value)} className={selectClass}>
              <option value="">{head ? "Previous analysis" : "Current comparison"}</option>
              {snapshots
                .filter((c) => c.sha !== head)
                .map((c) => (
                  <option key={c.sha} value={c.sha}>
                    {commitLabel(c)}
                  </option>
                ))}
            </select>
            <span aria-hidden="true">→</span>
            <label htmlFor="report-head" className="sr-only">
              With (head)
            </label>
            <select id="report-head" value={head} onChange={(e) => setHead(e.target.value)} className={selectClass}>
              <option value="">{base ? "Analysed head" : "Current comparison"}</option>
              {snapshots.map((c) => (
                <option key={c.sha} value={c.sha}>
                  {commitLabel(c)}
                </option>
              ))}
            </select>
          </>
        ) : (
          <span>
            {repo
              ? `${repo.full_name} is not analysed yet, so the report covers requirements only.`
              : "No GitHub repository connected, so the report covers requirements only."}
          </span>
        )}
      </div>
      <p className="-mt-4 max-w-4xl text-xs text-muted">
        The verdict comes from fixed rules over the stored requirements, trace links and findings. It is not proof
        that a release is safe. Each report is kept as it was generated.
      </p>

      {loadError && <NoticeBanner message={loadError} />}

      {report ? (
        <ReportView projectId={projectId} report={report} aside={aside} />
      ) : (
        <div className="grid items-start gap-[18px] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <p className="glass-flat px-6 py-5 text-sm text-ink-2">No report yet. Press Generate report.</p>
          <aside className="min-w-0 space-y-6">{aside}</aside>
        </div>
      )}

      {posting && repo && (
        <Modal title="Post to pull request" onClose={() => setPosting(false)}>
          <PullRequestPanel disabled={working !== null} tokenConfigured={repo.token_configured} onPost={postToPr} />
        </Modal>
      )}
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

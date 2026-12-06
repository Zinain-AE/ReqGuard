"use client";

// Analysis page (Step 11): compare two analysed commits. Shows the change impact (changed files and functions,
// affected components) and the drift and risk findings from fixed rules, which a person acknowledges or dismisses.
// Detection runs by itself after each Analyze; "Run" compares any two analysed commits. ?finding=ID highlights one.
// Calm dark look: Run detection in the header, the range below it, glass tiles that filter by severity.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ToastStack, useToasts } from "@/components/Toast";
import {
  ErrorBanner,
  NoticeBanner,
  PageHeader,
  SectionTitle,
  Skeleton,
  errorText,
  inputClass,
  primaryButton,
} from "@/components/ui";
import {
  DRIFT_CATEGORIES,
  DRIFT_CATEGORY_LABELS,
  DRIFT_STATUS_LABELS,
  DRIFT_STATUSES,
  decideFinding,
  getAnalysis,
  runAnalysis,
  saveAnalysisSettings,
  type AnalysedCommit,
  type AnalysisOverview,
  type AnalysisRun,
  type DriftCategory,
  type DriftFinding,
  type DriftStatus,
  type FindingSeverity,
  type RuleSettings,
} from "@/lib/api";
import ChangeImpact from "./ChangeImpact";
import { SEVERITY_LABELS } from "./DriftIndicator";
import FindingCard, { type DecisionAction } from "./FindingCard";
import RuleSettingsPanel from "./RuleSettingsPanel";

// Glass tiles as on the Reports page: big number, muted label
const TILE = "glass min-w-0 px-5 py-[18px] text-left";
const SEVERITY_TEXT: Record<FindingSeverity, string> = { high: "text-danger", medium: "text-warn", low: "text-ink-2" };
const SEVERITIES: FindingSeverity[] = ["high", "medium", "low"];

export function AnalysisHeader({ actions }: { actions?: React.ReactNode }) {
  return (
    <PageHeader
      crumbs={["Project", "Trace", "Analysis"]}
      title="Analysis"
      description="What changed between two analysed commits, what it can affect, and possible drift between requirements, code and tests."
      actions={actions}
    />
  );
}
type StatusFilter = "active" | DriftStatus | "all";

export function commitLabel(c: AnalysedCommit) {
  const when = (c.committed_at ?? c.analyzed_at).slice(0, 10);
  const title = c.title ? ` ${c.title.length > 50 ? `${c.title.slice(0, 50)}…` : c.title}` : "";
  return `${c.sha.slice(0, 7)}${title} (${when})${c.is_head ? " · head" : ""}`;
}

function Chip({ label, count, on, onClick }: { label: string; count: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-lg border px-3.5 py-2 text-sm transition-colors ${
        on
          ? "border-transparent bg-white/[0.14] text-[#F3F5FA]"
          : "border-[rgba(220,224,232,.18)] text-ink-2 hover:bg-white/[0.06]"
      }`}
    >
      {label} <span className={`tabular-nums ${on ? "text-ink" : "text-muted"}`}>{count}</span>
    </button>
  );
}

export function visibleFindings(
  findings: DriftFinding[],
  filters: { severity: FindingSeverity | ""; status: StatusFilter; category: DriftCategory | "" },
  highlight: number | null = null,
) {
  return findings.filter((f) => {
    if (f.id === highlight) return true;
    if (filters.severity && f.severity !== filters.severity) return false;
    if (filters.category && f.category !== filters.category) return false;
    if (filters.status === "active") return f.status !== "dismissed";
    if (filters.status !== "all") return f.status === filters.status;
    return true;
  });
}

export default function AnalysisView({ projectId }: { projectId: string }) {
  const highlight = Number(useSearchParams().get("finding")) || null;
  const [result, setResult] = useState<{ data?: AnalysisOverview; error?: string } | null>(null);
  const [run, setRun] = useState<AnalysisRun | null>(null);
  const [base, setBase] = useState("");
  const [head, setHead] = useState("");
  const [severity, setSeverity] = useState<FindingSeverity | "">("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [category, setCategory] = useState<DriftCategory | "">("");
  const [working, setWorking] = useState<string | null>(null);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    getAnalysis(projectId)
      .then((data) => {
        if (cancelled) return;
        setResult({ data });
        setRun(data.run);
        setBase(data.run?.base_sha ?? "");
        setHead(data.run?.head_sha ?? data.repo?.head_sha ?? "");
      })
      .catch((err) => !cancelled && setResult({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Bring the finding from ?finding= into view once it is on the page
  useEffect(() => {
    if (!highlight || !run) return;
    document.getElementById(`finding-${highlight}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [highlight, run]);

  const findings = useMemo(() => run?.findings ?? [], [run]);
  const ruleLabels = useMemo(
    () => Object.fromEntries((result?.data?.settings.rules ?? []).map((r) => [r.id, r.label])),
    [result],
  );

  async function act(label: string, action: () => Promise<void>) {
    if (working) return;
    setWorking(label);
    try {
      await action();
    } catch (err) {
      show("error", errorText(err));
    } finally {
      setWorking(null);
    }
  }

  function showRun(next: AnalysisRun) {
    setRun(next);
    setBase(next.base_sha ?? "");
    setHead(next.head_sha);
    const open = next.findings.filter((f) => f.status === "open").length;
    show("info", `Compared ${next.base_sha ? next.base_sha.slice(0, 7) : "nothing"} with ${next.head_sha.slice(0, 7)}: ${open} open finding(s).`);
  }

  const runNow = () => act("run", async () => showRun(await runAnalysis(projectId, base || null, head || null)));

  const decide = (finding: DriftFinding, action: DecisionAction, note: string | null) =>
    void act(`finding-${finding.id}`, async () => {
      const updated = await decideFinding(projectId, finding.id, action, note);
      setRun((current) =>
        current && { ...current, findings: current.findings.map((f) => (f.id === updated.id ? updated : f)) },
      );
    });

  const saveSettings = (settings: RuleSettings) =>
    void act("settings", async () => {
      const saved = await saveAnalysisSettings(projectId, settings);
      setResult((prev) => (prev?.data ? { data: { ...prev.data, settings: saved } } : prev));
      if (run) showRun(await runAnalysis(projectId, run.base_sha, run.head_sha));
      else show("info", "Settings saved.");
    });

  const data = result?.data;
  const busy = working !== null;
  const ready = Boolean(data?.repo && data.snapshots.length > 0);
  const header = (
    <AnalysisHeader
      actions={
        <button type="button" onClick={() => void runNow()} disabled={busy || !ready} className={primaryButton}>
          {working === "run" ? "Comparing…" : "Run detection"}
        </button>
      }
    />
  );
  const alone = (content: React.ReactNode) => (
    <div className="space-y-6">
      {header}
      {content}
    </div>
  );

  if (result?.error) return alone(<ErrorBanner message={`Could not load the analysis: ${result.error}`} />);
  if (!data) {
    return alone(
      <>
        <Skeleton height={40} width={560} />
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((n) => (
            <Skeleton key={n} height={96} className="rounded-[14px]!" />
          ))}
        </div>
      </>,
    );
  }

  if (!data.repo) {
    return alone(
      <NoticeBanner message="No GitHub repository yet. Connect one on the Repository page, then press Analyze there." />,
    );
  }
  if (data.snapshots.length === 0) {
    return alone(
      <NoticeBanner
        message={`${data.repo.full_name} is connected but not analysed yet. Press Analyze on the Repository page; change detection runs after each analysis.`}
      />,
    );
  }

  const shown = visibleFindings(findings, { severity, status, category }, highlight);
  const active = findings.filter((f) => f.status !== "dismissed");
  const statusCount = (s: DriftStatus) => findings.filter((f) => f.status === s).length;
  const categoryCount = (c: DriftCategory) => findings.filter((f) => f.category === c).length;

  const selectClass = `${inputClass} w-auto max-w-[22rem] py-1.5`;

  return (
    <div className="space-y-[22px]">
      {header}
      <div className="-mt-2 flex flex-wrap items-center gap-2.5 text-sm text-muted">
        <span>Compare</span>
        <label htmlFor="base-commit" className="sr-only">
          Compare (base)
        </label>
        <select id="base-commit" value={base} onChange={(e) => setBase(e.target.value)} className={selectClass}>
            <option value="">Previous analysis</option>
            {data.snapshots
              .filter((c) => c.sha !== head)
              .map((c) => (
                <option key={c.sha} value={c.sha}>
                  {commitLabel(c)}
                </option>
              ))}
        </select>
        <span aria-hidden="true">→</span>
        <label htmlFor="head-commit" className="sr-only">
          With (head)
        </label>
        <select id="head-commit" value={head} onChange={(e) => setHead(e.target.value)} className={selectClass}>
          {data.snapshots.map((c) => (
            <option key={c.sha} value={c.sha}>
              {commitLabel(c)}
            </option>
          ))}
        </select>
      </div>
      <p className="-mt-4 max-w-4xl text-xs text-muted">
        Detection runs after each Analyze on the Repository page. Findings come from fixed rules and point at
        possible problems to check; they are not proof. No findings does not mean a release is safe.
      </p>

      {!run ? (
        <p className="glass-flat px-6 py-5 text-sm text-ink-2">No comparison yet. Press Run detection.</p>
      ) : (
        <>
          <p className="text-base text-muted">
            {run.base_sha ? (
              <>
                Comparing{" "}
                <a href={`${run.repo_url}/commit/${run.base_sha}`} target="_blank" rel="noreferrer" className="font-mono text-sm text-ink-2 hover:text-ink hover:underline">
                  {run.base_sha.slice(0, 7)}
                </a>{" "}
                {run.base_title && <span className="text-ink">{run.base_title}</span>} with{" "}
              </>
            ) : (
              "Only "
            )}
            <a href={`${run.repo_url}/commit/${run.head_sha}`} target="_blank" rel="noreferrer" className="font-mono text-sm text-ink-2 hover:text-ink hover:underline">
              {run.head_sha.slice(0, 7)}
            </a>{" "}
            {run.head_title && <span className="text-ink">{run.head_title}</span>}
            <span className="text-sm text-muted">
              {" "}
              · {run.trigger === "analyze" ? "after Analyze" : "run by hand"}, {run.updated_at.slice(0, 16).replace("T", " ")}
            </span>
          </p>

          {run.notices.map((n) => (
            <NoticeBanner key={n} message={n} />
          ))}

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            {SEVERITIES.map((s) => {
              const count = active.filter((f) => f.severity === s).length;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSeverity(severity === s ? "" : s)}
                  aria-pressed={severity === s}
                  title={severity === s ? "Show every severity" : `Show only ${SEVERITY_LABELS[s].toLowerCase()} findings`}
                  className={`${TILE} transition-colors hover:bg-white/[0.2]! ${
                    severity === s ? "border-accent! ring-1 ring-accent" : ""
                  }`}
                >
                  <span className={`block text-[30px] leading-tight font-semibold tabular-nums ${count ? SEVERITY_TEXT[s] : "text-ink-2"}`}>
                    {count}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted">{SEVERITY_LABELS[s]} findings</span>
                </button>
              );
            })}
            <div className={TILE}>
              <div className="text-[30px] leading-tight font-semibold text-ink tabular-nums">
                {run.impact.counts?.affected ?? 0}
              </div>
              <div className="mt-0.5 text-sm text-muted">Affected components</div>
            </div>
            <div className={TILE}>
              <div className="text-[30px] leading-tight font-semibold text-ink tabular-nums">
                {run.impact.requirements.length}
              </div>
              <div className="mt-0.5 text-sm text-muted">Affected requirements</div>
            </div>
          </div>

          <section aria-labelledby="findings-heading" className="space-y-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id="findings-heading" className="mr-2 text-lg font-semibold text-ink">
                Findings
              </h2>
              <Chip label="Not dismissed" count={active.length} on={status === "active"} onClick={() => setStatus("active")} />
              {DRIFT_STATUSES.map((s) => (
                <Chip
                  key={s}
                  label={DRIFT_STATUS_LABELS[s]}
                  count={statusCount(s)}
                  on={status === s}
                  onClick={() => setStatus(s)}
                />
              ))}
              <Chip label="All" count={findings.length} on={status === "all"} onClick={() => setStatus("all")} />
              <select
                aria-label="Filter by category"
                value={category}
                onChange={(e) => setCategory(e.target.value as DriftCategory | "")}
                className={`${inputClass} ml-auto w-auto`}
              >
                <option value="">All categories</option>
                {DRIFT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {DRIFT_CATEGORY_LABELS[c]} ({categoryCount(c)})
                  </option>
                ))}
              </select>
            </div>
            {findings.length === 0 ? (
              <p className="glass-flat px-6 py-5 text-sm text-ink-2">
                The rules found nothing to check between these commits. Links come from the{" "}
                <Link href="/traceability" className="font-medium text-accent hover:underline">
                  Traceability
                </Link>{" "}
                page; requirements without links cannot drift.
              </p>
            ) : shown.length === 0 ? (
              <p className="glass-flat px-6 py-5 text-sm text-ink-2">Nothing matches these filters.</p>
            ) : (
              <div className="space-y-3.5">
                {shown.map((f) => (
                  <FindingCard
                    key={`${f.id}-${f.status}`}
                    finding={f}
                    repoUrl={run.repo_url}
                    ruleLabels={ruleLabels}
                    highlighted={f.id === highlight}
                    busy={busy}
                    onDecide={decide}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="impact-heading" className="glass-flat px-6 py-5">
            <SectionTitle className="mb-3">
              <span id="impact-heading">Change impact</span>
            </SectionTitle>
            <ChangeImpact run={run} />
          </section>
        </>
      )}

      <details className="glass-flat group">
        <summary className="cursor-pointer list-none rounded-[14px] px-6 py-4 transition-colors hover:bg-white/[0.04]">
          <span className="text-lg font-semibold text-ink">Settings</span>{" "}
          <span className="text-sm text-muted">rules, import depth, wide impact threshold, critical paths</span>
        </summary>
        <div className="border-t border-line px-6 py-5">
          <RuleSettingsPanel
            settings={data.settings}
            rules={data.settings.rules}
            busy={working === "settings"}
            onSave={saveSettings}
          />
        </div>
      </details>

      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

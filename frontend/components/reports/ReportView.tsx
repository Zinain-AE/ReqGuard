// One stored release readiness report (Step 12), laid out as in docs/design/Reports.html: the verdict card (big
// verdict, AI summary marked as a suggestion, the rules that fired and the not-proof note), four tiles, Top findings
// beside the side panels, then requirements without tests, requirement findings, the coverage table, the change
// impact and notes. Read-only: findings are decided on the Analysis page, and the report is a snapshot of the moment
// it was generated.

import Link from "next/link";
import { CoverageBadge } from "@/components/trace/LinkChip";
import { SEVERITY_LABELS } from "@/components/analysis/DriftIndicator";
import { IdTag, type BadgeTone } from "@/components/ui";
import {
  DRIFT_CATEGORY_LABELS,
  DRIFT_STATUS_LABELS,
  REPORT_TRIGGER_LABELS,
  reportExportUrl,
  type FindingSeverity,
  type ReleaseReport,
  type ReportFinding,
  type Verdict,
} from "@/lib/api";

// Verdict colours; the "Not ready" dot pulses (.alarm in globals.css, still under reduced motion)
export const VERDICT_STYLE: Record<Verdict, { text: string; dot: string; tone: BadgeTone }> = {
  not_ready: { text: "text-danger", dot: "alarm bg-[#FF6B5E]", tone: "danger" },
  needs_attention: { text: "text-warn", dot: "bg-warn", tone: "warning" },
  ready_to_review: { text: "text-ok", dot: "bg-ok", tone: "success" },
};

const SEVERITY_TEXT: Record<FindingSeverity, string> = { high: "text-danger", medium: "text-warn", low: "text-ink-2" };
const SEVERITY_ORDER: Record<FindingSeverity, number> = { high: 0, medium: 1, low: 2 };

export function shortSha(sha: string | null | undefined) {
  return sha ? sha.slice(0, 7) : "—";
}

export function when(iso: string) {
  return iso.slice(0, 16).replace("T", " ");
}

function CommitLink({ repoUrl, sha, title }: { repoUrl: string | undefined; sha: string; title?: string | null }) {
  if (!repoUrl) return <span className="font-mono text-sm text-ink-2">{shortSha(sha)}</span>;
  return (
    <a
      href={`${repoUrl}/commit/${sha}`}
      target="_blank"
      rel="noreferrer"
      title={title ?? undefined}
      className="font-mono text-sm text-ink-2 hover:text-ink hover:underline"
    >
      {shortSha(sha)}
    </a>
  );
}

// The compared range and pull request, for the page header: "Range 349b784 → 314b1ac · pull request #1"
export function ReportRange({ report }: { report: ReleaseReport }) {
  const c = report.content;
  const repoUrl = c.repository?.url;
  if (!c.repository) return <>No GitHub repository connected, so the report covers requirements only.</>;
  return (
    <>
      {c.range.head_sha ? (
        <>
          Range{" "}
          {c.range.base_sha ? (
            <>
              <CommitLink repoUrl={repoUrl} sha={c.range.base_sha} title={c.range.base_title} />
              <span className="text-ink-2"> → </span>
              <CommitLink repoUrl={repoUrl} sha={c.range.head_sha} title={c.range.head_title} />
            </>
          ) : (
            <>
              <CommitLink repoUrl={repoUrl} sha={c.range.head_sha} title={c.range.head_title} /> (first analysed commit)
            </>
          )}
        </>
      ) : (
        "Nothing compared yet"
      )}
      {c.range.pr_number && c.range.pr_url && (
        <>
          {" · "}
          <a
            href={c.range.pr_url}
            target="_blank"
            rel="noreferrer"
            title={c.range.pr_title ?? undefined}
            className="text-accent hover:underline"
          >
            pull request #{c.range.pr_number}
          </a>
        </>
      )}
    </>
  );
}

function Tile({
  value,
  label,
  color,
  extra,
}: {
  value: React.ReactNode;
  label: string;
  color: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="glass min-w-0 px-5 py-[18px]">
      <div className={`text-[30px] leading-tight font-semibold tabular-nums ${color}`}>{value}</div>
      <div className="mt-0.5 text-sm text-muted">{label}</div>
      {extra}
    </div>
  );
}

// A detail section below Top findings: the glass look without blur, as these can be long
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="glass-flat px-6 py-5">
      <h2 className="mb-3 text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function FindingRow({ f, index }: { f: ReportFinding; index: number }) {
  return (
    <li
      style={{ "--rise-delay": `${Math.min(index + 1, 10) * 0.05}s` } as React.CSSProperties}
      className="rise-in grid grid-cols-[72px_88px_minmax(0,1fr)] gap-4 rounded-[10px] p-4 transition-colors hover:bg-white/[0.08] sm:grid-cols-[90px_100px_minmax(0,1fr)]"
    >
      <span className={`text-sm font-semibold ${SEVERITY_TEXT[f.severity]}`}>{SEVERITY_LABELS[f.severity]}</span>
      <span className="font-mono text-sm text-ink-2">{f.requirement_code ?? "—"}</span>
      <div className="min-w-0">
        <p className="text-base leading-[1.45] text-ink">{f.title}</p>
        <p className="mt-1 text-sm text-muted">
          <span className="text-ink-2">Check: </span>
          {f.recommended_check}
        </p>
        <details className="mt-1.5 text-[13px] text-muted">
          <summary className="w-fit cursor-pointer rounded-sm text-accent hover:underline">Evidence</summary>
          <div className="mt-1.5 space-y-1">
            <p>
              {DRIFT_STATUS_LABELS[f.status]} · {DRIFT_CATEGORY_LABELS[f.category]} ·{" "}
              <span className="font-mono">{f.rule}</span>
            </p>
            <p className="text-ink-2">{f.message}</p>
            {f.files.length > 0 && (
              <p className="font-mono break-all">{f.files.map((file) => file.path).join(", ")}</p>
            )}
            {f.note && <p>Note: {f.note}</p>}
          </div>
        </details>
      </div>
    </li>
  );
}

export default function ReportView({
  projectId,
  report,
  aside,
}: {
  projectId: string;
  report: ReleaseReport;
  aside?: React.ReactNode;
}) {
  const c = report.content;
  const s = c.summary;
  const style = VERDICT_STYLE[report.verdict];
  const open = s.findings.open;
  const acknowledged =
    (s.findings.acknowledged.high ?? 0) + (s.findings.acknowledged.medium ?? 0) + (s.findings.acknowledged.low ?? 0);
  const req = s.requirement_findings ?? null;
  const findings = [...c.findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const highest = (counts: Partial<Record<FindingSeverity, number>> | undefined) =>
    counts?.high ? "text-danger" : counts?.medium ? "text-warn" : "text-ink-2";

  return (
    <div className="space-y-6">
      <section
        aria-label="Verdict"
        className="glass slide-in flex flex-col gap-5 px-[30px] py-[26px] md:flex-row md:items-center md:gap-8"
      >
        <div className="flex items-center gap-4 md:w-[300px] md:shrink-0">
          <span aria-hidden="true" className={`size-[18px] shrink-0 rounded-full! ${style.dot}`} />
          <span className={`text-[36px] leading-tight font-semibold ${style.text}`}>{report.verdict_label}</span>
        </div>
        <div className="min-w-0 flex-1">
          {report.summary_text && (
            <p className="text-base leading-relaxed text-[#D8DCE4]">{report.summary_text}</p>
          )}
          {report.reasons.length > 0 ? (
            <ul
              className={`space-y-1 ${report.summary_text ? "mt-3 text-sm text-ink-2" : "text-base leading-relaxed text-[#D8DCE4]"}`}
            >
              {report.reasons.map((r) => (
                <li key={r.rule}>
                  {r.text} <span className="font-mono text-xs text-muted">{r.rule}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-base text-[#D8DCE4]">No verdict rule fired.</p>
          )}
          <p className="mt-2 text-[13px] text-muted">
            {report.summary_text && (
              <>Summary · AI suggestion, written from the stored report data only. Check it against the details. </>
            )}
            {report.disclaimer}
          </p>
        </div>
      </section>

      <p className="text-sm text-muted">
        Report #{report.id} · {when(report.created_at)} UTC · {REPORT_TRIGGER_LABELS[report.trigger]}
        {report.created_by && <> · {report.created_by}</>}
        {c.repository && (
          <>
            {" · "}
            <a href={c.repository.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              {c.repository.full_name}
            </a>
          </>
        )}
        {c.range.head_title && <> · {c.range.head_title}</>}
        {c.range.pr_title && <> · PR: {c.range.pr_title}</>}
        {" · "}
        <a href={reportExportUrl(projectId, report.id, "csv")} download className="text-accent hover:underline">
          Export CSV
        </a>
      </p>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Tile value={`${s.requirements.approved} / ${s.requirements.total}`} label="Approved requirements" color="text-ink" />
        <Tile
          value={c.without_tests.length}
          label="Approved without tests"
          color={c.without_tests.length ? "text-warn" : "text-ok"}
        />
        <Tile
          value={`${open.high ?? 0} / ${open.medium ?? 0} / ${open.low ?? 0}`}
          label="Code findings H / M / L"
          color={highest(open)}
        />
        <Tile
          value={req ? `${req.open.high ?? 0} / ${req.open.medium ?? 0} / ${req.open.low ?? 0}` : "—"}
          label="Requirement findings H / M / L"
          color={highest(req?.open)}
          extra={
            req && req.high_requirements.length > 0 ? (
              <div className="mt-1.5 text-[13px] text-danger">High: {req.high_requirements.join(", ")}</div>
            ) : null
          }
        />
      </div>
      <p className="-mt-2 text-sm text-muted">
        Verified requirements <span className="text-ink-2 tabular-nums">{`${s.coverage.counts.verified ?? 0}/${s.coverage.total}`}</span>
        {" · "}Acknowledged findings <span className="text-ink-2 tabular-nums">{acknowledged}</span>
        {" · "}Unanswered questions{" "}
        <span className={`tabular-nums ${s.clarifications.unanswered ? "text-warn" : "text-ink-2"}`}>
          {s.clarifications.unanswered}
        </span>
        {" · "}Tasks done <span className="text-ink-2 tabular-nums">{`${s.tasks.by_status.done ?? 0}/${s.tasks.total}`}</span>
      </p>

      <div className="grid items-start gap-[18px] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          {/* No backdrop blur: the list can be long */}
          <section aria-label="Top findings" className="glass-flat px-3 pt-[18px] pb-2">
            <h2 className="mb-1.5 flex items-baseline gap-2 px-4 text-lg font-semibold text-ink">
              Top findings <span className="text-sm font-normal text-muted">code findings in this range ({c.findings.length})</span>
            </h2>
            {findings.length === 0 ? (
              <p className="px-4 pt-1 pb-3 text-sm text-ink-2">
                No open or acknowledged code findings in this range. That does not mean the release is safe.
              </p>
            ) : (
              <>
                <ul>
                  {findings.map((f, i) => (
                    <FindingRow key={f.id} f={f} index={i} />
                  ))}
                </ul>
                <p className="px-4 pt-1 pb-2 text-xs text-muted">
                  Acknowledge or dismiss findings on the{" "}
                  <Link href="/analysis" className="text-accent hover:underline">
                    Analysis page
                  </Link>
                  , then generate a new report.
                </p>
              </>
            )}
          </section>

          <Section title="Approved requirements without tests">
            {c.without_tests.length === 0 ? (
              <p className="text-sm text-ink-2">Every approved requirement has at least one linked test.</p>
            ) : (
              <ul className="divide-y divide-line">
                {c.without_tests.map((u) => (
                  <li key={u.code} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm">
                    <IdTag>{u.code}</IdTag>
                    <span className="min-w-0 flex-1 text-ink">{u.statement}</span>
                    <CoverageBadge coverage={u.coverage} title={u.reason} />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Requirement findings">
            {req === null ? (
              <p className="text-sm text-ink-2">Not counted in this report (made before requirement findings were shown).</p>
            ) : (
              <div className="space-y-1.5 text-sm text-ink-2">
                <p>
                  Open validation findings on approved requirements (vague, missing information, conflict…): high{" "}
                  {req.open.high ?? 0}, medium {req.open.medium ?? 0}, low {req.open.low ?? 0}.
                </p>
                {req.high_requirements.length > 0 && (
                  <p className="flex flex-wrap items-center gap-1.5">
                    With a high one:
                    {req.high_requirements.map((code) => (
                      <IdTag key={code}>{code}</IdTag>
                    ))}
                    <Link href="/requirements" className="text-accent hover:underline">
                      Review on the Requirements page
                    </Link>
                  </p>
                )}
              </div>
            )}
          </Section>

          <Section title="Coverage of approved requirements">
            {c.coverage.length === 0 ? (
              <p className="text-sm text-ink-2">No approved requirements yet.</p>
            ) : (
              <div className="-mx-2 overflow-x-auto">
                <table className="w-full min-w-[36rem] border-collapse text-sm">
                  <thead className="border-b border-line text-left text-[13px] text-muted">
                    <tr>
                      <th className="px-2 py-2 font-normal">Requirement</th>
                      <th className="px-2 py-2 font-normal">Coverage</th>
                      <th className="px-2 py-2 font-normal">Tests</th>
                      <th className="px-2 py-2 font-normal">Criteria</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {c.coverage.map((r) => (
                      <tr key={r.code} className="transition-colors hover:bg-white/[0.06]">
                        <td className="px-2 py-2 align-top">
                          <IdTag>{r.code}</IdTag> <span className="text-ink">{r.statement}</span>
                        </td>
                        <td className="px-2 py-2 align-top">
                          <CoverageBadge coverage={r.coverage} title={r.reason} />
                        </td>
                        <td className="px-2 py-2 align-top font-mono text-xs break-all text-ink-2">
                          {r.tests.length ? r.tests.join(", ") : "—"}
                        </td>
                        <td className="px-2 py-2 align-top text-xs text-ink-2 tabular-nums">
                          {r.criteria_total ? `${r.criteria_covered}/${r.criteria_total}` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          {c.impact && (
            <Section title="Change impact">
              <div className="space-y-1.5 text-sm text-ink-2">
                <p>
                  Files: {c.impact.counts.added ?? 0} added, {c.impact.counts.modified ?? 0} modified,{" "}
                  {c.impact.counts.deleted ?? 0} deleted, {c.impact.counts.renamed ?? 0} renamed · functions changed:{" "}
                  {c.impact.counts.functions ?? 0} · components affected: {c.impact.counts.affected ?? 0}
                </p>
                {c.impact.requirements.length > 0 && (
                  <p className="flex flex-wrap items-center gap-1.5">
                    Affected requirements:
                    {c.impact.requirements.map((r) => (
                      <IdTag key={r.code}>{r.direct ? r.code : `${r.code} (indirect)`}</IdTag>
                    ))}
                  </p>
                )}
                {c.impact.dependency_files.length > 0 && (
                  <p>
                    Dependency files changed:{" "}
                    <span className="font-mono text-xs">{c.impact.dependency_files.join(", ")}</span>
                  </p>
                )}
                {c.impact.files.length > 0 && (
                  <p className="font-mono text-xs break-all text-muted">
                    {c.impact.files.map((f) => `${f.path} (${f.change})`).join(", ")}
                    {c.impact.files_total > c.impact.files.length &&
                      ` … ${c.impact.files_total - c.impact.files.length} more`}
                  </p>
                )}
              </div>
            </Section>
          )}

          {c.notices.length > 0 && (
            <Section title="Notes">
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-ink-2">
                {c.notices.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        {aside && <aside className="min-w-0 space-y-6">{aside}</aside>}
      </div>
    </div>
  );
}

// One stored release readiness report (Step 12): the verdict with its reasons and the disclaimer at the top, the
// AI summary marked as a suggestion, summary tiles, then approved requirements without tests, findings with their
// evidence and recommended check, the coverage table, the change impact and notes. Read-only: findings are decided
// on the Analysis page, and the report is a snapshot of the moment it was generated.

import Link from "next/link";
import { CoverageBadge } from "@/components/trace/LinkChip";
import { SEVERITY_LABELS, SEVERITY_TONE } from "@/components/analysis/DriftIndicator";
import { IdTag, StatusDot, cardClass, secondaryButton, type BadgeTone } from "@/components/ui";
import {
  DRIFT_CATEGORY_LABELS,
  DRIFT_STATUS_LABELS,
  REPORT_TRIGGER_LABELS,
  reportExportUrl,
  type ReleaseReport,
  type ReportFinding,
  type Verdict,
} from "@/lib/api";

const HEADING = "mb-2 font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase";
const TILE = "flex h-full min-w-0 flex-col justify-between gap-1 rounded-md border border-line bg-stage-tint px-3 py-2 text-sm";
// Same colours as StatusDot (components/ui.tsx), but the label may wrap to a second line
const DOT: Record<BadgeTone, string> = {
  neutral: "bg-muted",
  accent: "bg-accent",
  stage: "bg-stage",
  success: "bg-ok",
  warning: "bg-warn",
  danger: "bg-danger",
};

export const VERDICT_STYLE: Record<Verdict, { box: string; text: string; tone: BadgeTone }> = {
  not_ready: { box: "border-danger/30 bg-danger-soft", text: "text-danger", tone: "danger" },
  needs_attention: { box: "border-warn/30 bg-warn-soft", text: "text-warn", tone: "warning" },
  ready_to_review: { box: "border-ok/30 bg-ok-soft", text: "text-ok", tone: "success" },
};

export function shortSha(sha: string | null | undefined) {
  return sha ? sha.slice(0, 7) : "—";
}

export function when(iso: string) {
  return iso.slice(0, 16).replace("T", " ");
}

function CommitLink({ repoUrl, sha }: { repoUrl: string | undefined; sha: string }) {
  if (!repoUrl) return <span className="font-mono">{shortSha(sha)}</span>;
  return (
    <a href={`${repoUrl}/commit/${sha}`} target="_blank" rel="noreferrer" className="font-mono text-stage hover:underline">
      {shortSha(sha)}
    </a>
  );
}

function Tile({ value, label, tone = "neutral" }: { value: React.ReactNode; label: string; tone?: BadgeTone }) {
  return (
    <div className={TILE}>
      <span className="font-mono text-xl font-semibold text-ink tabular-nums">{value}</span>
      <span className="flex items-start gap-1.5 text-xs leading-snug text-ink-2">
        <span aria-hidden="true" className={`mt-[0.3rem] h-1.5 w-1.5 shrink-0 rounded-full ${DOT[tone]}`} />
        <span className="min-w-0 break-words">{label}</span>
      </span>
    </div>
  );
}

function FindingRow({ f }: { f: ReportFinding }) {
  return (
    <li className="space-y-1.5 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusDot tone={SEVERITY_TONE[f.severity]} className="font-medium text-ink!">
          {SEVERITY_LABELS[f.severity]}
        </StatusDot>
        <span className="text-xs text-ink-2">{DRIFT_STATUS_LABELS[f.status]}</span>
        <span className="text-xs text-ink-2">{DRIFT_CATEGORY_LABELS[f.category]}</span>
        {f.requirement_code && <IdTag>{f.requirement_code}</IdTag>}
      </div>
      <p className="text-sm font-medium text-ink">{f.title}</p>
      <p className="text-sm text-ink-2">{f.message}</p>
      {f.files.length > 0 && (
        <p className="font-mono text-xs break-all text-ink-2">{f.files.map((file) => file.path).join(", ")}</p>
      )}
      <p className="text-sm text-ink">
        <span className="font-medium">Recommended check: </span>
        {f.recommended_check}
      </p>
      {f.note && <p className="text-xs text-ink-2">Note: {f.note}</p>}
    </li>
  );
}

export function VerdictBanner({ report }: { report: ReleaseReport }) {
  const style = VERDICT_STYLE[report.verdict];
  return (
    <section aria-label="Verdict" className={`rounded-md border p-4 ${style.box}`}>
      <p className="font-mono text-[11px] font-medium tracking-wider text-ink-2 uppercase">Verdict</p>
      <p className={`text-2xl font-semibold ${style.text}`}>{report.verdict_label}</p>
      {report.reasons.length > 0 ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-ink">
          {report.reasons.map((r) => (
            <li key={r.rule}>
              {r.text} <span className="font-mono text-xs text-ink-2">{r.rule}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink">No verdict rule fired.</p>
      )}
      <p className="mt-3 text-xs text-ink-2">{report.disclaimer}</p>
    </section>
  );
}

export default function ReportView({ projectId, report }: { projectId: string; report: ReleaseReport }) {
  const c = report.content;
  const s = c.summary;
  const repoUrl = c.repository?.url;
  const open = s.findings.open;
  const acknowledged = (s.findings.acknowledged.high ?? 0) + (s.findings.acknowledged.medium ?? 0) + (s.findings.acknowledged.low ?? 0);
  const req = s.requirement_findings ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-2">
          <span className="font-medium text-ink">Report #{report.id}</span> · {when(report.created_at)} UTC ·{" "}
          {REPORT_TRIGGER_LABELS[report.trigger]}
          {report.created_by && <> · {report.created_by}</>}
        </p>
        <div className="flex gap-2">
          <a href={reportExportUrl(projectId, report.id, "pdf")} download className={secondaryButton}>
            Export PDF
          </a>
          <a href={reportExportUrl(projectId, report.id, "csv")} download className={secondaryButton}>
            Export CSV
          </a>
        </div>
      </div>

      <VerdictBanner report={report} />

      <p className="text-sm text-ink-2">
        {c.repository ? (
          <>
            <a href={c.repository.url} target="_blank" rel="noreferrer" className="text-stage hover:underline">
              {c.repository.full_name}
            </a>
            {c.range.head_sha ? (
              <>
                {" · "}
                {c.range.base_sha ? (
                  <>
                    <CommitLink repoUrl={repoUrl} sha={c.range.base_sha} /> → <CommitLink repoUrl={repoUrl} sha={c.range.head_sha} />
                  </>
                ) : (
                  <>
                    <CommitLink repoUrl={repoUrl} sha={c.range.head_sha} /> (first analysed commit)
                  </>
                )}
                {c.range.head_title && <span className="text-ink"> {c.range.head_title}</span>}
              </>
            ) : (
              " · nothing compared yet"
            )}
            {c.range.pr_number && c.range.pr_url && (
              <>
                {" · "}
                <a href={c.range.pr_url} target="_blank" rel="noreferrer" className="text-stage hover:underline">
                  PR #{c.range.pr_number}
                </a>
                {c.range.pr_title && <span className="text-ink"> {c.range.pr_title}</span>}
              </>
            )}
          </>
        ) : (
          "No GitHub repository connected."
        )}
      </p>

      {report.summary_text && (
        <section aria-label="AI summary" className="rounded-md border border-dashed border-stage bg-stage-wash p-3">
          <p className="mb-1 font-mono text-[11px] font-medium tracking-wider text-stage uppercase">
            Summary · AI suggestion
          </p>
          <p className="text-sm text-ink">{report.summary_text}</p>
          <p className="mt-1 text-xs text-ink-2">Written by AI from the stored findings only. Check it against the details below.</p>
        </section>
      )}

      {/* 8 tiles: 2 rows of 4 on wide screens, 4 rows of 2 on phones; every row the same height */}
      <div className="grid auto-rows-fr grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile value={`${s.requirements.approved}/${s.requirements.total}`} label="Approved requirements" tone="stage" />
        <Tile
          value={`${s.coverage.counts.verified ?? 0}/${s.coverage.total}`}
          label="Verified requirements"
          tone={s.coverage.counts.verified ? "success" : "neutral"}
        />
        <Tile value={c.without_tests.length} label="Approved without tests" tone={c.without_tests.length ? "warning" : "success"} />
        <Tile value={`${open.high ?? 0} / ${open.medium ?? 0} / ${open.low ?? 0}`} label="Code findings H/M/L" tone={open.high ? "danger" : open.medium ? "warning" : "neutral"} />
        <Tile
          value={req ? `${req.open.high ?? 0} / ${req.open.medium ?? 0} / ${req.open.low ?? 0}` : "—"}
          label="Req. findings H/M/L"
          tone={req?.open.high ? "danger" : req?.open.medium ? "warning" : "neutral"}
        />
        <Tile value={acknowledged} label="Acknowledged findings" />
        <Tile value={s.clarifications.unanswered} label="Unanswered questions" tone={s.clarifications.unanswered ? "warning" : "neutral"} />
        <Tile value={`${s.tasks.by_status.done ?? 0}/${s.tasks.total}`} label="Tasks done" />
      </div>

      <section>
        <h2 className={HEADING}>Approved requirements without tests</h2>
        {c.without_tests.length === 0 ? (
          <p className="text-sm text-ink-2">Every approved requirement has at least one linked test.</p>
        ) : (
          <ul className={`${cardClass} divide-y divide-line`}>
            {c.without_tests.map((u) => (
              <li key={u.code} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <IdTag>{u.code}</IdTag>
                <span className="min-w-0 flex-1 text-ink">{u.statement}</span>
                <CoverageBadge coverage={u.coverage} title={u.reason} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className={HEADING}>Code findings ({c.findings.length})</h2>
        {c.findings.length === 0 ? (
          <p className="text-sm text-ink-2">
            No open or acknowledged code findings in this range. That does not mean the release is safe.
          </p>
        ) : (
          <>
            <ul className={`${cardClass} divide-y divide-line`}>
              {c.findings.map((f) => (
                <FindingRow key={f.id} f={f} />
              ))}
            </ul>
            <p className="mt-1 text-xs text-ink-2">
              Acknowledge or dismiss findings on the{" "}
              <Link href="/analysis" className="text-stage hover:underline">
                Analysis page
              </Link>
              , then generate a new report.
            </p>
          </>
        )}
      </section>

      <section>
        <h2 className={HEADING}>Requirement findings</h2>
        {req === null ? (
          <p className="text-sm text-ink-2">Not counted in this report (made before requirement findings were shown).</p>
        ) : (
          <div className={`${cardClass} space-y-1.5 p-3 text-sm text-ink`}>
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
                <Link href="/requirements" className="text-stage hover:underline">
                  Review on the Requirements page
                </Link>
              </p>
            )}
          </div>
        )}
      </section>

      <section>
        <h2 className={HEADING}>Coverage of approved requirements</h2>
        {c.coverage.length === 0 ? (
          <p className="text-sm text-ink-2">No approved requirements yet.</p>
        ) : (
          <div className={`${cardClass} overflow-x-auto`}>
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead className="border-b border-line bg-subtle text-left text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Requirement</th>
                  <th className="px-3 py-2 font-medium">Coverage</th>
                  <th className="px-3 py-2 font-medium">Tests</th>
                  <th className="px-3 py-2 font-medium">Criteria</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {c.coverage.map((r) => (
                  <tr key={r.code}>
                    <td className="px-3 py-1.5 align-top">
                      <IdTag>{r.code}</IdTag> <span className="text-ink">{r.statement}</span>
                    </td>
                    <td className="px-3 py-1.5 align-top">
                      <CoverageBadge coverage={r.coverage} title={r.reason} />
                    </td>
                    <td className="px-3 py-1.5 align-top font-mono text-xs break-all text-ink-2">
                      {r.tests.length ? r.tests.join(", ") : "—"}
                    </td>
                    <td className="px-3 py-1.5 align-top text-xs text-ink-2 tabular-nums">
                      {r.criteria_total ? `${r.criteria_covered}/${r.criteria_total}` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {c.impact && (
        <section>
          <h2 className={HEADING}>Change impact</h2>
          <div className={`${cardClass} space-y-1.5 p-3 text-sm text-ink`}>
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
                Dependency files changed: <span className="font-mono text-xs">{c.impact.dependency_files.join(", ")}</span>
              </p>
            )}
            {c.impact.files.length > 0 && (
              <p className="font-mono text-xs break-all text-ink-2">
                {c.impact.files.map((f) => `${f.path} (${f.change})`).join(", ")}
                {c.impact.files_total > c.impact.files.length && ` … ${c.impact.files_total - c.impact.files.length} more`}
              </p>
            )}
          </div>
        </section>
      )}

      {c.notices.length > 0 && (
        <section>
          <h2 className={HEADING}>Notes</h2>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-ink-2">
            {c.notices.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

"use client";

import { sourceLabel } from "@/components/SourceBadge";
import { ErrorBanner, QuoteBlock, Skeleton, secondaryButton } from "@/components/ui";
import { VoicePlayer } from "@/components/VoiceNote";
import type { Requirement, RequirementDetail } from "@/lib/api";
import Clarifications from "./Clarifications";
import TaskSummary from "./TaskSummary";
import TraceLinksSummary from "./TraceLinksSummary";
import TestCasesSummary from "./TestCasesSummary";
import { FindingList, QualitySummary } from "./ValidationFindings";
import VersionHistory from "./VersionHistory";
import {
  ChangeRequestBadge,
  Confidence,
  ModelBadge,
  NFR_LABELS,
  SourceLine,
  formatTime,
  requirementStatusLabel,
  typeLabel,
} from "./labels";

// Loaded detail of the open requirement: { data } or { error }; null while loading
export type DetailState = { data?: RequirementDetail; error?: string } | null;

// The open requirement (docs/design/Requirements.html): ID and status, the sentence, the client's words,
// findings, then the actions; below them clarification, test cases, task, trace links, sources and history.
// Beside the list on wide screens (a glass card that stays in view), over the page on narrow ones.
export default function RequirementPanel({
  projectId,
  requirement: r,
  detail,
  codes,
  mergedHere,
  onRetry,
  onClose,
  actions,
  busy = false,
  onOpenRequirement,
  onMergeInto,
  onDetail,
  notify,
}: {
  projectId: string;
  requirement: Requirement;
  detail: DetailState;
  codes: Map<number, string>;
  // Requirements merged into this one
  mergedHere: Requirement[];
  onRetry: () => void;
  onClose: () => void;
  actions?: React.ReactNode;
  busy?: boolean;
  onOpenRequirement?: (id: number) => void;
  // Merge this requirement into another (from a possible-duplicate finding)
  onMergeInto?: (id: number) => void;
  // A clarification action returned the updated requirement
  onDetail: (updated: RequirementDetail) => void;
  notify: (kind: "info" | "error", text: string) => void;
}) {
  const v = r.current;
  const mergedInto = r.merged_into_id ? codes.get(r.merged_into_id) : undefined;
  const status = requirementStatusLabel(r, mergedInto);

  return (
    <aside
      aria-label={`Details of ${r.code}`}
      className="fixed inset-0 z-30 flex flex-col gap-[18px] overflow-y-auto bg-panel-solid px-6 py-6 lg:sticky lg:inset-auto lg:top-[88px] lg:z-auto lg:max-h-[calc(100vh-112px)] lg:w-[440px] lg:shrink-0 lg:rounded-[14px] lg:border lg:border-[rgba(220,224,232,.2)] lg:bg-[rgba(150,156,168,.14)] lg:px-7 lg:py-[26px] lg:shadow-[inset_0_1px_0_rgba(255,255,255,.14),0_24px_60px_rgba(0,0,0,.4)] lg:backdrop-blur-[24px] lg:backdrop-saturate-[1.4]"
    >
      <header className="flex items-center gap-3">
        <span className="font-mono text-[15px] text-[#DCE4FF]">{r.code}</span>
        <span className={`text-sm ${status.className}`}>{status.text}</span>
        {r.version_count > 1 && <span className="font-mono text-xs text-muted">v{r.version_count}</span>}
        <button
          type="button"
          aria-label="Close details"
          onClick={onClose}
          className="ml-auto rounded-md px-2 py-0.5 text-xl leading-none text-muted transition-colors hover:bg-white/[0.08] hover:text-ink"
        >
          ×
        </button>
      </header>

      <div>
        <h2 className="m-0 text-[21px] leading-[1.4] font-semibold text-ink">{v.statement}</h2>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>
            {typeLabel(v)}
            {v.nfr_category && ` · ${NFR_LABELS[v.nfr_category] ?? v.nfr_category}`}
          </span>
          {r.module_name && <span>Module: {r.module_name}</span>}
          {v.actor && <span>Actor: {v.actor}</span>}
          <span className="tabular-nums">
            Confidence <Confidence value={v.confidence} />
          </span>
          <ModelBadge model={v.ai_model} />
        </p>
      </div>

      {/* The client's own words, unchanged */}
      {r.sources.length === 0 ? (
        <p className="rounded-[10px] bg-black/[0.22] px-3.5 py-3 text-sm text-muted">Source message was deleted.</p>
      ) : (
        r.sources.map((s) => (
          <figure
            key={`${s.message_id}-${s.source_sentence}`}
            className="m-0 rounded-[10px] bg-black/[0.22] px-3.5 py-3 text-[15px] leading-[1.55] text-ink-2"
          >
            <figcaption className="mb-1 text-[13px] text-muted">
              From {s.channel || sourceLabel(s.source)}
              {s.author && ` · ${s.author}`}
            </figcaption>
            <blockquote className="m-0">“{s.source_sentence}”</blockquote>
          </figure>
        ))
      )}

      {(r.status === "rejected" || r.status === "merged" || r.change_request_for || r.approval || mergedHere.length > 0) && (
        <div className="space-y-2.5">
          {r.status === "rejected" && (
            <p className="rounded-[10px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
              {r.reject_reason ? `Rejected: ${r.reject_reason}` : "Rejected. No reason given."}
            </p>
          )}
          {r.status === "merged" && (
            <p className="rounded-[10px] border border-line bg-white/[0.04] px-3.5 py-2.5 text-sm text-ink-2">
              Merged into {mergedInto ?? "a requirement that no longer exists"}.
            </p>
          )}
          {r.change_request_for && <ChangeRequestBadge requirement={r} />}
          {r.approval && (
            <p className="rounded-[10px] border border-ok/25 bg-ok-soft px-3.5 py-2.5 text-sm text-ok">
              Version {r.approval.version} approved{r.approval.approved_by_name && ` by ${r.approval.approved_by_name}`} on{" "}
              {formatTime(r.approval.approved_at)}.
              {r.approval.override_reason && (
                <span className="mt-1 block text-xs">
                  Approved over {r.approval.open_high_finding_ids.length} open High finding
                  {r.approval.open_high_finding_ids.length === 1 ? "" : "s"}. Reason: {r.approval.override_reason}
                </span>
              )}
            </p>
          )}
          {mergedHere.length > 0 && (
            <p className="text-xs text-muted">
              Merged here: <span className="font-mono text-ink-2">{mergedHere.map((m) => m.code).join(", ")}</span>
            </p>
          )}
        </div>
      )}

      {/* Findings */}
      {r.quality_score === null ? (
        <p className="text-sm text-muted">Not validated yet. Click Validate at the top of the page.</p>
      ) : detail?.data ? (
        <FindingList detail={detail.data} disabled={busy} onOpen={onOpenRequirement} onMergeInto={onMergeInto} />
      ) : (
        <Loading detail={detail} what="findings" onRetry={onRetry} />
      )}

      {actions}

      {r.quality_score !== null && (
        <Section title="Quality">
          <QualitySummary requirement={r} />
        </Section>
      )}

      <Section title="Clarification">
        {detail?.data ? (
          <Clarifications
            key={detail.data.id}
            projectId={projectId}
            detail={detail.data}
            disabled={busy}
            onDetail={onDetail}
            notify={notify}
          />
        ) : (
          <Loading detail={detail} what="clarification questions" onRetry={onRetry} />
        )}
      </Section>

      <Section title="Test cases">
        {detail?.data ? (
          <TestCasesSummary projectId={projectId} detail={detail.data} disabled={busy} onDetail={onDetail} notify={notify} />
        ) : (
          <Loading detail={detail} what="test cases" onRetry={onRetry} />
        )}
      </Section>

      <Section title="Task">
        {detail?.data ? <TaskSummary detail={detail.data} /> : <Loading detail={detail} what="the task" onRetry={onRetry} />}
      </Section>

      <Section title="Trace links">
        {detail?.data ? (
          <TraceLinksSummary projectId={projectId} detail={detail.data} />
        ) : (
          <Loading detail={detail} what="trace links" onRetry={onRetry} />
        )}
      </Section>

      <Section title="Source messages">
        {detail?.data ? (
          <SourceMessages projectId={projectId} detail={detail.data} codes={codes} />
        ) : (
          <Loading detail={detail} what="source messages" onRetry={onRetry} />
        )}
      </Section>

      <Section title="Version history">
        {detail?.data ? (
          <VersionHistory versions={detail.data.versions} />
        ) : (
          <Loading detail={detail} what="version history" onRetry={onRetry} />
        )}
      </Section>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-4">
      <h3 className="mb-2.5 text-[15px] font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

function Loading({ detail, what, onRetry }: { detail: DetailState; what: string; onRetry: () => void }) {
  if (detail?.error) {
    return (
      <div className="space-y-2">
        <ErrorBanner message={`Could not load ${what}: ${detail.error}`} />
        <button type="button" onClick={onRetry} className={secondaryButton}>
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-2" aria-label={`Loading ${what}`}>
      <Skeleton height={12} />
      <Skeleton height={12} width="75%" />
    </div>
  );
}

function SourceMessages({
  projectId,
  detail,
  codes,
}: {
  projectId: string;
  detail: RequirementDetail;
  codes: Map<number, string>;
}) {
  if (detail.sources.length === 0) return <p className="text-sm text-muted">Source message was deleted.</p>;
  return (
    <ul className="space-y-3">
      {detail.sources.map((s) => (
        <li key={`${s.message_id}-${s.source_sentence}`}>
          <QuoteBlock channel={s.channel || sourceLabel(s.source)} meta={<SourceLine source={s} />}>
            <span className="block max-h-48 overflow-y-auto">
              <HighlightedMessage text={s.message_text} sentence={s.source_sentence} />
            </span>
          </QuoteBlock>
          {s.has_audio && <VoicePlayer projectId={projectId} messageId={s.message_id} />}
          {s.merged_from_id && (
            <p className="mt-1 pl-3 text-xs text-muted">
              From <span className="font-mono">{codes.get(s.merged_from_id) ?? "a merged requirement"}</span>
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function HighlightedMessage({ text, sentence }: { text: string; sentence: string }) {
  const at = text.indexOf(sentence);
  const mark = (
    <mark className="rounded-sm bg-refine/20 px-0.5 text-ink underline decoration-refine/50 underline-offset-2">
      {sentence}
    </mark>
  );
  return (
    <span className="whitespace-pre-line text-sm text-ink">
      {at < 0 ? (
        mark
      ) : (
        <>
          {text.slice(0, at)}
          {mark}
          {text.slice(at + sentence.length)}
        </>
      )}
    </span>
  );
}

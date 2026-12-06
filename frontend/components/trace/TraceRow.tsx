"use client";

// One requirement of the traceability matrix (Step 10): coverage, code links, test links and its acceptance criteria.
// A requirement with no counted test link gets an amber background, so test gaps stand out.
// Clicking the row shows it in the 3D stack above the table.

import DriftIndicator from "@/components/analysis/DriftIndicator";
import type { TraceLink, TraceRow as Row } from "@/lib/api";
import LinkChip, { CoverageBadge } from "./LinkChip";

export type LinkActions = {
  confirm: (link: TraceLink) => void;
  reject: (link: TraceLink) => void;
  add: (row: Row) => void;
};

// Shared with the header row in TraceabilityView
export const TRACE_GRID = "grid grid-cols-[200px_170px_minmax(0,1fr)_minmax(0,260px)_64px] gap-4";

function Links({
  links,
  busy,
  actions,
  empty,
  emptyClass,
}: {
  links: TraceLink[];
  busy: boolean;
  actions: LinkActions;
  empty: string;
  emptyClass: string;
}) {
  if (links.length === 0) return <p className={`text-sm ${emptyClass}`}>{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {links.map((link) => (
        <LinkChip
          key={link.id}
          link={link}
          busy={busy}
          onConfirm={() => actions.confirm(link)}
          onReject={() => actions.reject(link)}
        />
      ))}
    </ul>
  );
}

export default function TraceRow({
  row,
  index,
  busy,
  actions,
  selected,
  onSelect,
}: {
  row: Row;
  index: number;
  busy: boolean;
  actions: LinkActions;
  selected: boolean;
  onSelect: () => void;
}) {
  const hasTest = row.verifies.some((l) => l.live);
  const covered = row.criteria.filter((c) => c.covered).length;
  return (
    <li
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      style={{ "--rise-delay": `${Math.min(index, 10) * 0.05}s` } as React.CSSProperties}
      className={`rise-in ${TRACE_GRID} cursor-pointer items-start rounded-[10px] border p-4 transition-colors ${
        selected ? "border-trace/45" : "border-transparent"
      } ${hasTest ? "hover:bg-white/[0.08]" : "bg-warn/10 hover:bg-warn/15"}`}
    >
      <div className="min-w-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          aria-pressed={selected}
          title="Show in the stack above"
          className={`rounded-sm font-mono text-sm hover:text-ink ${selected ? "text-[#DCE4FF]" : "text-ink-2"}`}
        >
          {row.requirement.code}
        </button>
        <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-muted">{row.requirement.statement}</p>
        {(row.requirement.module_name || row.drift) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
            {row.requirement.module_name && <span>{row.requirement.module_name}</span>}
            <DriftIndicator drift={row.drift} />
          </div>
        )}
      </div>
      <div className="min-w-0 text-[15px]">
        <CoverageBadge coverage={row.coverage} />
        <p className="mt-1 text-xs text-muted">{row.coverage_reason}</p>
        {row.criteria.length > 0 && (
          <p
            className="mt-1 text-xs text-muted"
            title={row.criteria
              .map((c) => `${c.code}: ${c.covered ? `tested by ${c.test_cases.join(", ")}` : "no linked test"}`)
              .join("\n")}
          >
            Criteria with a test: <span className="font-mono text-ink-2">{covered}/{row.criteria.length}</span>
          </p>
        )}
        {row.pending > 0 && (
          <p className="mt-1 text-xs font-medium text-trace">
            {row.pending} AI {row.pending === 1 ? "suggestion" : "suggestions"} to review
          </p>
        )}
      </div>
      <div className="min-w-0" onClick={(e) => e.stopPropagation()}>
        <Links links={row.implements} busy={busy} actions={actions} empty="No code link" emptyClass="text-muted" />
      </div>
      <div className="min-w-0" onClick={(e) => e.stopPropagation()}>
        <Links links={row.verifies} busy={busy} actions={actions} empty="No test link" emptyClass="text-warn" />
      </div>
      <div className="text-right">
        <button
          type="button"
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation();
            actions.add(row);
          }}
          className="rounded-md border border-line-strong bg-white/[0.04] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink transition-colors hover:bg-white/[0.12] disabled:opacity-50"
        >
          + Link
        </button>
      </div>
    </li>
  );
}

"use client";

import { useEffect } from "react";
import { Skeleton } from "@/components/ui";
import type { Requirement } from "@/lib/api";
import { requirementSignal, requirementStatusLabel } from "./labels";

// The requirement list (docs/design/Requirements.html): ID, the full sentence and one status line per row.
// A glass look without backdrop blur, because the list can be long. Sources and details are in the panel.

type ListProps = {
  rows: Requirement[];
  // Code of each requirement, for "Merged into REQ-004"
  codes: Map<number, string>;
  activeId: number | null;
  onOpen: (id: number) => void;
  selected: Set<number>;
  // Rows with a request in flight
  busy: Set<number>;
  onToggle: (id: number) => void;
  onToggleAll: (on: boolean) => void;
};

export default function RequirementTable({
  rows,
  codes,
  activeId,
  onOpen,
  selected,
  busy,
  onToggle,
  onToggleAll,
}: ListProps) {
  useEffect(() => {
    if (activeId !== null) document.getElementById(rowId(activeId))?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const ticked = rows.filter((r) => selected.has(r.id)).length;

  return (
    <section aria-label="Requirements" className="glass-flat p-2.5">
      <label className="flex w-fit cursor-pointer items-center gap-2.5 px-4 pt-2 pb-1 text-xs text-muted">
        <input
          type="checkbox"
          checked={ticked === rows.length}
          ref={(el) => {
            if (el) el.indeterminate = ticked > 0 && ticked < rows.length;
          }}
          onChange={(e) => onToggleAll(e.target.checked)}
          className="accent-refine"
        />
        Select all shown
      </label>
      <ul>
        {rows.map((r, i) => (
          <Row
            key={r.id}
            index={i}
            requirement={r}
            mergedInto={r.merged_into_id ? codes.get(r.merged_into_id) : undefined}
            active={r.id === activeId}
            onOpen={() => onOpen(r.id)}
            ticked={selected.has(r.id)}
            busy={busy.has(r.id)}
            onToggle={() => onToggle(r.id)}
          />
        ))}
      </ul>
    </section>
  );
}

const rowId = (id: number) => `requirement-${id}`;

export function TableSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading requirements" className="glass-flat space-y-1 p-2.5">
      {[0, 1, 2, 3, 4].map((n) => (
        <div key={n} className="flex gap-4 p-4">
          <Skeleton width={64} height={16} />
          <div className="flex-1 space-y-2.5">
            <Skeleton width="85%" height={16} />
            <Skeleton width="40%" height={12} />
          </div>
        </div>
      ))}
    </section>
  );
}

function Row({
  index,
  requirement: r,
  mergedInto,
  active,
  onOpen,
  ticked,
  busy,
  onToggle,
}: {
  index: number;
  requirement: Requirement;
  mergedInto?: string;
  active: boolean;
  onOpen: () => void;
  ticked: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  const closed = r.status === "rejected" || r.status === "merged";
  const status = requirementStatusLabel(r, mergedInto);
  const signal = requirementSignal(r);
  return (
    <li
      id={rowId(r.id)}
      aria-current={active ? "true" : undefined}
      aria-busy={busy}
      // Rows fade in one after another; later rows do not wait longer than half a second
      style={{ "--rise-delay": `${Math.min(index, 10) * 0.05}s` } as React.CSSProperties}
      className={`rise-in flex scroll-my-2 items-start gap-3 rounded-[10px] border transition-colors ${
        active ? "border-refine/35 bg-refine/14" : "border-transparent hover:bg-white/[0.08]"
      } ${busy ? "pointer-events-none opacity-40" : closed ? "opacity-70" : ""}`}
    >
      <input
        type="checkbox"
        aria-label={`Select ${r.code}`}
        checked={ticked}
        onChange={onToggle}
        className="mt-[22px] ml-4 shrink-0 accent-refine"
      />
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 gap-4 rounded-[10px] py-4 pr-4 text-left focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className={`w-[72px] shrink-0 font-mono text-sm leading-6 ${active ? "text-[#DCE4FF]" : "text-ink-2"}`}>
          {r.code}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-base leading-normal text-ink ${active ? "font-medium" : ""}`}>
            {r.current.statement}
          </span>
          <span className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            <span className={status.className}>{status.text}</span>
            {r.module_name && <span>{r.module_name}</span>}
            {signal && (
              <span className={signal.className} title={signal.title}>
                {signal.text}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

"use client";

// The selected requirement as a tilted stack of three glass layers: the requirement, the code that implements it
// and the tests that verify it, joined by moving wires (docs/design/Traceability.html). Built from the row's real
// links: a side with no counted link, or only an AI suggestion, is shown in amber.

import DriftIndicator from "@/components/analysis/DriftIndicator";
import { COVERAGE_LABELS, type Coverage, type TraceLink, type TraceRow } from "@/lib/api";
import { COVERAGE_TEXT, linkLabel } from "./LinkChip";
import s from "./TraceStack.module.css";

// What the coverage means, in cautious words
const COVERAGE_NOTE: Record<Coverage, string> = {
  not_started: "no code or test link yet",
  code_only: "possible test gap",
  tests_only: "possible missing code link",
  code_and_tests: "code and tests linked",
  verified: "every criterion has a linked test",
};

type Tone = { bg: string; border: string; title: string };
const BLUE: Tone = { bg: "rgb(107 140 255 / .18)", border: "rgb(147 171 255 / .6)", title: "#B3C4FF" };
const VIOLET: Tone = { bg: "rgb(167 139 250 / .18)", border: "rgb(195 177 255 / .6)", title: "#D6CAFF" };
const GREEN: Tone = { bg: "rgb(126 226 168 / .14)", border: "rgb(126 226 168 / .6)", title: "#A8EFC6" };
const AMBER: Tone = { bg: "rgb(240 190 122 / .14)", border: "rgb(240 190 122 / .65)", title: "#F6D3A1" };

// One side of the stack: the counted links, else the AI suggestions waiting for a person, else nothing
function side(links: TraceLink[], verb: string, missing: string, tone: Tone) {
  const live = links.filter((l) => l.live);
  const pending = links.filter((l) => !l.live && l.status === "suggested");
  if (live.length > 0) {
    const commit = live.find((l) => l.target_type === "commit");
    const first = live.find((l) => l.target_type !== "commit") ?? live[0];
    const hash = commit ? /^([0-9a-f]{7,40})\b/i.exec(commit.target_label)?.[1] : undefined;
    return {
      tone,
      title: `${verb} · ${hash ?? `${live.length} ${live.length === 1 ? "link" : "links"}`}`,
      body: linkLabel(first) + (live.length > 1 ? ` +${live.length - 1} more` : ""),
      ok: true,
    };
  }
  if (pending.length > 0) {
    const best = pending[0];
    const confidence = best.confidence !== null ? ` · ${Math.round(best.confidence * 100)}%` : "";
    return { tone: AMBER, title: `${verb} · AI suggestion, not confirmed`, body: linkLabel(best) + confidence, ok: false };
  }
  return { tone: AMBER, title: `${verb} · missing`, body: missing, ok: false };
}

function Layer({ x, y, tone, title, body }: { x: number; y: number; tone: Tone; title: string; body: string }) {
  return (
    <div
      className={`${s.layer} absolute w-[300px] rounded-[14px] border-[1.5px] px-5 py-[18px]`}
      style={{ left: x, top: y, background: tone.bg, borderColor: tone.border }}
    >
      <div className="truncate text-[15px] font-medium" style={{ color: tone.title }}>
        {title}
      </div>
      <div className="mt-1.5 line-clamp-2 text-[19px] leading-[1.35] break-words text-[#F3F5FA]">{body}</div>
    </div>
  );
}

export default function TraceStack({ row }: { row: TraceRow }) {
  const r = row.requirement;
  const code = side(row.implements, "Implements", "No linked code yet", VIOLET);
  const test = side(row.verifies, "Verifies", "No linked test yet", GREEN);
  const covered = row.criteria.filter((c) => c.covered).length;

  return (
    <section
      aria-label={`Trace of ${r.code}`}
      className={`glass ${s.stage} flex flex-col gap-7 overflow-hidden px-8 py-[26px] md:h-[380px] md:flex-row`}
    >
      <div className="flex shrink-0 flex-col gap-3.5 md:w-[330px]">
        <div className="text-[15px] text-muted">Selected requirement</div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-base text-[#DCE4FF]">{r.code}</span>
          {r.module_name && <span className="text-sm text-muted">{r.module_name}</span>}
          <DriftIndicator drift={row.drift} />
        </div>
        <h2 className="m-0 line-clamp-3 text-[22px] leading-[1.35] font-semibold text-ink">{r.statement}</h2>
        <div className={`text-base font-medium ${COVERAGE_TEXT[row.coverage]}`}>
          {COVERAGE_LABELS[row.coverage]}: {COVERAGE_NOTE[row.coverage]}
        </div>
        <p className="m-0 line-clamp-2 text-sm leading-normal text-muted">
          {row.coverage_reason}
          {row.criteria.length > 0 && ` Criteria with a test: ${covered}/${row.criteria.length}.`}
        </p>
        <p className="m-0 hidden text-[15px] leading-[1.55] text-muted md:block">
          Hover the stack to straighten it. Hover a layer to lift it.
        </p>
      </div>

      <div className="relative h-[340px] min-w-0 flex-1 md:h-auto" aria-hidden="true">
        <div className={`${s.plane} absolute top-[-40px] left-[max(0px,calc(50%-280px))] h-[420px] w-[460px]`}>
          <Layer x={0} y={0} tone={BLUE} title="Requirement · approved" body={`${r.code} · ${r.statement}`} />
          <Layer x={80} y={140} tone={code.tone} title={code.title} body={code.body} />
          <Layer x={160} y={280} tone={test.tone} title={test.title} body={test.body} />
          <svg width="460" height="420" viewBox="0 0 460 420" className="pointer-events-none absolute top-0 left-0">
            <path
              className={s.wire}
              d="M140 92 C 160 110, 190 125, 220 140"
              fill="none"
              stroke={code.ok ? "#C3B1FF" : "#F0BE7A"}
              strokeWidth="3"
            />
            <path
              className={s.wire}
              d="M220 232 C 240 250, 270 265, 300 280"
              fill="none"
              stroke={test.ok ? "#7EE2A8" : "#F0BE7A"}
              strokeWidth="3"
            />
          </svg>
        </div>
      </div>
    </section>
  );
}

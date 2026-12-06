"use client";

// One task on the Tasks page (Step 9), laid out as in docs/design/Tasks.html: IDs and title, the person (assigned,
// or the AI's suggestion with Accept / Change / Reject), the status as coloured text, and the Jira key. Below:
// test cases, why it is in its group, moving it, and the "needs review" note. Nothing is assigned until the lead acts.

import Link from "next/link";
import { TASK_STATUS_LABELS, type MemberRef, type Task, type TaskGroup, type TaskStatus } from "@/lib/api";

// The mockup's four columns on wider screens; stacked on phones
const TASK_GRID = "md:grid md:grid-cols-[minmax(0,1fr)_300px_120px_110px] md:gap-x-[18px]";

// Work in hand in blue, done in green, the rest in quiet text
const STATUS_TEXT: Record<TaskStatus, string> = {
  suggested: "text-muted",
  assigned: "text-ink-2",
  in_progress: "text-refine",
  done: "text-ok",
};

const smallButton = "rounded-md px-2 py-0.5 text-xs font-medium transition-colors disabled:opacity-50";
const smallSelect =
  "rounded-md border border-line bg-white/[0.04] px-1.5 py-0.5 text-xs text-ink-2 transition-colors hover:bg-white/[0.1] disabled:opacity-50";

export type TaskActions = {
  accept: (task: Task) => void;
  reject: (task: Task) => void;
  suggest: (task: Task) => void;
  assign: (task: Task, memberId: number) => void;
  setStatus: (task: Task, status: TaskStatus) => void;
  move: (task: Task, groupId: number) => void;
  reviewed: (task: Task) => void;
};

export default function TaskRow({
  task: t,
  index,
  members,
  groups,
  busy,
  actions,
}: {
  task: Task;
  index: number;
  members: MemberRef[];
  groups: TaskGroup[];
  busy: boolean;
  actions: TaskActions;
}) {
  const s = t.suggestion;
  const pending = t.assignee === null && s?.status === "suggested" && s.member !== null;
  const others = groups.filter((g) => g.id !== t.group_id);
  // The suggestion's reason still explains the assignee only when the lead accepted that same person
  const assigneeReason =
    t.assignee && s?.status === "accepted" && s.member?.id === t.assignee.id ? s.reason : "Picked by you";

  const assignSelect = members.length > 0 && (
    <select
      aria-label={`Assign ${t.code} to`}
      value=""
      disabled={busy}
      onChange={(e) => e.target.value && actions.assign(t, Number(e.target.value))}
      className={smallSelect}
    >
      <option value="">{t.assignee || pending ? "Change…" : "Assign to…"}</option>
      {members
        .filter((m) => m.id !== t.assignee?.id)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
    </select>
  );

  return (
    <li
      style={{ "--rise-delay": `${Math.min(index, 10) * 0.05}s` } as React.CSSProperties}
      className="rise-in rounded-[10px] p-4 transition-colors hover:bg-white/[0.08]"
    >
      <div className={`${TASK_GRID} flex flex-col gap-3 md:items-center`}>
        {/* IDs and title */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 font-mono text-[13px]">
            <span className="text-muted">{t.code}</span>
            <span className="text-ink-2">{t.requirement.code}</span>
            {!t.requirement.approved && <span className="font-sans text-xs text-warn">Not approved</span>}
          </div>
          <p className="mt-1 text-base leading-[1.45] text-ink">{t.requirement.statement}</p>
        </div>

        {/* The person: assigned, suggested, or nobody yet */}
        <div className="min-w-0">
          {t.assignee ? (
            <>
              <div className="text-[15px] font-medium text-ink">{t.assignee.name}</div>
              <div className="mt-0.5 text-[13px] text-muted">{assigneeReason}</div>
              <div className="mt-1.5">{assignSelect}</div>
            </>
          ) : pending ? (
            <>
              <div className="text-[15px] font-medium text-ink">
                {s!.member!.name} <span className="text-xs font-normal text-trace">AI suggestion</span>
              </div>
              <div className="mt-0.5 text-[13px] text-muted">
                Suggested: {s!.reason}
                {s!.alternative && <> · next best {s!.alternative.name}</>}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => actions.accept(t)}
                  disabled={busy}
                  className={`${smallButton} border border-ok/35 text-ok hover:bg-ok-soft`}
                >
                  Accept
                </button>
                {assignSelect}
                <button
                  type="button"
                  onClick={() => actions.reject(t)}
                  disabled={busy}
                  className={`${smallButton} text-danger hover:bg-danger-soft`}
                >
                  Reject
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-[13px] text-muted">
                {s?.status === "rejected" && s.member
                  ? `Suggestion of ${s.member.name} rejected.`
                  : s?.reason || "No suggestion yet."}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => actions.suggest(t)}
                  disabled={busy || members.length === 0}
                  className={`${smallButton} border border-line text-accent hover:bg-accent-soft`}
                >
                  Suggest
                </button>
                {assignSelect}
              </div>
            </>
          )}
        </div>

        {/* Status as coloured text; a menu once someone is assigned */}
        <div className="min-w-0 text-sm font-medium">
          {t.needs_review && (
            <div className="text-warn" title={t.needs_review_reason ?? ""}>
              Needs review
            </div>
          )}
          {t.assignee ? (
            <select
              aria-label={`Status of ${t.code}`}
              value={t.status}
              disabled={busy}
              onChange={(e) => actions.setStatus(t, e.target.value as TaskStatus)}
              className={`-ml-0.5 max-w-full cursor-pointer rounded-sm bg-transparent py-0.5 font-medium hover:bg-white/[0.06] disabled:opacity-50 ${
                t.needs_review ? "text-xs" : "text-sm"
              } ${STATUS_TEXT[t.status]}`}
            >
              <option value="assigned">Assigned</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
              <option value="suggested">Unassign</option>
            </select>
          ) : (
            <span className={`${t.needs_review ? "text-xs" : ""} ${STATUS_TEXT[t.status]}`}>
              {TASK_STATUS_LABELS[t.status]}
            </span>
          )}
        </div>

        {/* Jira issue */}
        <div className="min-w-0">
          {t.jira_issue_key ? (
            t.jira_url ? (
              <a
                href={t.jira_url}
                target="_blank"
                rel="noreferrer"
                title="Open in Jira"
                className="font-mono text-[13px] text-[#A9BBFF] hover:text-[#D3DCFF]"
              >
                {t.jira_issue_key}
              </a>
            ) : (
              <span className="font-mono text-[13px] text-[#A9BBFF]">{t.jira_issue_key}</span>
            )
          ) : (
            <span className="text-[13px] text-muted">Not in Jira</span>
          )}
        </div>
      </div>

      {t.needs_review && (
        <p className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-warn/25 bg-warn/10 px-3 py-1.5 text-xs text-warn">
          {t.needs_review_reason}. Check the task still fits the requirement.
          <button
            type="button"
            onClick={() => actions.reviewed(t)}
            disabled={busy}
            className={`${smallButton} ml-auto border border-warn/35 hover:bg-warn/15`}
          >
            Mark reviewed
          </button>
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span>
          Test cases: {t.test_cases.accepted} accepted / {t.test_cases.total}
          {t.test_cases.codes.length > 0 && <span className="font-mono">{` (${t.test_cases.codes.join(", ")})`}</span>}{" "}
          ·{" "}
          <Link href={`/test-cases?requirement=${t.requirement.id}`} className="font-medium text-accent hover:underline">
            Open
          </Link>
        </span>
        <span className="min-w-0">
          <span className="text-ink-2">{t.group_origin === "user" ? "Placed by you: " : "Why here: "}</span>
          {t.grouping_reason}
        </span>
        {others.length > 0 && (
          <select
            aria-label={`Move ${t.code} to another group`}
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && actions.move(t, Number(e.target.value))}
            className={`${smallSelect} ml-auto`}
          >
            <option value="">Move to…</option>
            {others.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </div>
    </li>
  );
}

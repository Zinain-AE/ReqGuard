// Workload per team member on the Tasks page (Step 9), as glass cards (docs/design/Tasks.html): initial, name and
// skills, open tasks with a bar, then in progress, done and pending suggestions.

import Link from "next/link";
import type { MemberWorkload } from "@/lib/api";

// The bar fills at 5 open tasks, or at the busiest member's count when that is higher
const BAR_SCALE = 5;

export default function WorkloadSummary({ workload, projectId }: { workload: MemberWorkload[]; projectId: string }) {
  if (workload.length === 0) {
    return (
      <p className="glass-flat px-6 py-5 text-sm text-ink-2">
        No team members yet. Add members with their skills on the{" "}
        <Link href={`/projects/${projectId}/team`} className="font-medium text-accent hover:underline">
          Team
        </Link>{" "}
        page to get assignee suggestions.
      </p>
    );
  }
  const scale = Math.max(BAR_SCALE, ...workload.map((w) => w.assigned + w.in_progress));
  return (
    <section aria-label="Workload per member">
      <ul className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {workload.map((w) => {
          const open = w.assigned + w.in_progress;
          const extra = [
            w.in_progress && `${w.in_progress} in progress`,
            w.done && `${w.done} done`,
            w.pending_suggestions &&
              `${w.pending_suggestions} ${w.pending_suggestions === 1 ? "suggestion" : "suggestions"}`,
          ].filter(Boolean);
          return (
            <li key={w.member.id} className="glass flex flex-col gap-2.5 px-5 py-[18px]">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-[38px] shrink-0 items-center justify-center rounded-full! bg-white/[0.12] text-[15px] font-semibold text-ink"
                >
                  {w.member.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-base font-medium text-ink">{w.member.name}</span>
                    <span className="font-mono text-[11px] text-muted">{w.member.role}</span>
                  </div>
                  <div className="truncate text-[13px] text-muted" title={w.member.skills.join(", ")}>
                    {w.member.skills.length ? w.member.skills.join(", ") : "No skills entered"}
                  </div>
                </div>
              </div>
              <div className="text-sm text-ink-2">
                {open} open {open === 1 ? "task" : "tasks"}
                {extra.length > 0 && <span className="text-muted"> · {extra.join(" · ")}</span>}
              </div>
              <div
                role="meter"
                aria-label={`Open tasks of ${w.member.name}`}
                aria-valuemin={0}
                aria-valuemax={scale}
                aria-valuenow={open}
                className="h-1.5 rounded-[3px] bg-white/10"
              >
                <div className="h-1.5 rounded-[3px] bg-deliver" style={{ width: `${(open / scale) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getProjectSummary, type ProjectSummary } from "@/lib/api";
import { useSelectedProject } from "@/lib/selectedProject";

type Step = { key: keyof Omit<ProjectSummary, "project_id" | "last_activity">; label: string; href: string };

export const LIFECYCLE_STEPS: Step[] = [
  { key: "messages", label: "messages", href: "/messages" },
  { key: "requirements", label: "requirements", href: "/requirements" },
  { key: "approved", label: "approved", href: "/requirements" },
  { key: "tasks", label: "tasks", href: "/tasks" },
  { key: "traced", label: "traced", href: "/traceability" },
];

// "42 messages → 18 requirements → 9 approved → 7 tasks → 4 traced" for the selected project.
// Reloads on every navigation, so the counts follow what was just done on a page.
export default function LifecycleStrip() {
  const pathname = usePathname();
  const projectId = useSelectedProject();
  const [summary, setSummary] = useState<ProjectSummary | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let stale = false;
    getProjectSummary(projectId)
      .then((s) => !stale && setSummary(s))
      .catch(() => !stale && setSummary(null));
    return () => {
      stale = true;
    };
  }, [projectId, pathname]);

  if (!projectId) return null;
  const current = summary && String(summary.project_id) === projectId ? summary : null;

  return (
    <div className="border-b border-line bg-panel/70">
      <LifecycleCounts
        summary={current}
        activeHref={pathname}
        className="px-4 py-1.5 sm:px-6"
        label="Lifecycle of the selected project"
      />
    </div>
  );
}

// The counts as a row of links; also used on the project cards
export function LifecycleCounts({
  summary,
  activeHref,
  className = "",
  label,
  linked = true,
}: {
  summary: ProjectSummary | null;
  activeHref?: string;
  className?: string;
  label: string;
  linked?: boolean;
}) {
  return (
    <ol aria-label={label} className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-2 ${className}`}>
      {LIFECYCLE_STEPS.map((step, i) => {
        const value = summary ? summary[step.key] : null;
        const active = activeHref !== undefined && activeHref.startsWith(step.href) && step.key !== "approved";
        const content = (
          <>
            <span className={`font-mono tabular-nums ${value ? "font-medium text-ink" : "text-muted"}`}>
              {value ?? "–"}
            </span>{" "}
            {step.label}
          </>
        );
        return (
          <li key={step.key} className="flex items-center gap-1.5">
            {i > 0 && (
              <span aria-hidden="true" className="text-line-strong">
                →
              </span>
            )}
            {linked ? (
              <Link
                href={step.href}
                className={`rounded-sm px-1 py-0.5 hover:bg-subtle hover:text-ink ${active ? "text-accent" : ""}`}
              >
                {content}
              </Link>
            ) : (
              <span className="px-1 py-0.5">{content}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

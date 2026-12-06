"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import LifecycleScene, { labelClass, type SceneBlock } from "@/components/home/LifecycleScene";
import { NewProjectForm } from "@/components/projects";
import {
  EmptyState,
  ErrorBanner,
  GlassCard,
  IdTag,
  PageHeader,
  Skeleton,
  StatusText,
  errorText,
  ghostButton,
  primaryButton,
  type BadgeTone,
} from "@/components/ui";
import {
  getMe,
  getProjectAttention,
  getProjectSummary,
  listProjects,
  listReports,
  type Project,
  type ProjectAttention,
  type ProjectSummary,
  type ReportListItem,
  type Verdict,
} from "@/lib/api";
import { setSelectedProject, useSelectedProject } from "@/lib/selectedProject";

// "Good morning" ... from the browser's clock (only after loading, so the prerendered page stays the same)
function greetingNow() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export default function HomePage() {
  const selected = useSelectedProject();
  const [name, setName] = useState("");
  const [greeting, setGreeting] = useState("Welcome back");
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    getMe()
      .then((u) => setName(u.name.split(/\s+/)[0] ?? ""))
      .catch(() => setName(""))
      .finally(() => setGreeting(greetingNow()));
    listProjects()
      .then(setProjects)
      .catch((err) => setError(errorText(err)));
  }, []);

  // The top bar keeps the selection valid, so it is the project last worked on
  const current = projects?.find((p) => String(p.id) === selected) ?? null;

  const newProjectButton = (
    <button type="button" onClick={() => setShowForm(true)} className={primaryButton}>
      New project
    </button>
  );

  return (
    <div>
      <PageHeader
        crumbs={["ReqGuard", "Home"]}
        title={name ? `${greeting}, ${name}` : greeting}
        description="Where every requirement in this project stands today."
        actions={
          <>
            {projects && projects.length > 0 && (
              <Link href="/projects" className={ghostButton}>
                All projects
              </Link>
            )}
            {!showForm && newProjectButton}
          </>
        }
      />

      <div className="flex flex-col gap-7">
        <ErrorBanner message={error} />

        {showForm && (
          <NewProjectForm
            onCreated={(project) => {
              setProjects((list) => [project, ...(list ?? [])]);
              setSelectedProject(project.id); // the top bar picks it up and reloads its list
              setShowForm(false);
            }}
            onCancel={() => setShowForm(false)}
          />
        )}

        {projects?.length === 0 ? (
          <EmptyState action={!showForm && newProjectButton}>No projects yet. Create your first one.</EmptyState>
        ) : current ? (
          <>
            <LifecycleCard project={current} />
            <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
              <NeedsAttention projects={projects ?? []} />
              <ReleaseReadiness project={current} />
            </div>
          </>
        ) : (
          !error && <LoadingCards />
        )}
      </div>
    </div>
  );
}

function LoadingCards() {
  return (
    <>
      <GlassCard padding="px-8 pt-7 pb-8">
        <Skeleton width={200} height={20} />
        <Skeleton className="mx-auto mt-6 max-w-[1040px]" height={300} />
      </GlassCard>
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <GlassCard>
          <Skeleton width={160} height={20} />
          <Skeleton className="mt-4" height={120} />
        </GlassCard>
        <GlassCard>
          <Skeleton width={160} height={20} />
          <Skeleton className="mt-4" height={120} />
        </GlassCard>
      </div>
    </>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

type StageLabel = { label: string; href: string; colorClass: string; count: number; unit: string; note: string };

// The selected project's lifecycle: 3D blocks, then the count, stage and meaning under each block
function LifecycleCard({ project }: { project: Project }) {
  const [summary, setSummary] = useState<ProjectSummary | null>(null);
  const [attention, setAttention] = useState<ProjectAttention | null>(null);

  useEffect(() => {
    let stale = false;
    getProjectSummary(project.id)
      .then((s) => !stale && setSummary(s))
      .catch(() => !stale && setSummary(null));
    // Same read as "Needs attention" at the same moment, so it is shared (lib/apiCache.ts)
    getProjectAttention(project.id)
      .then((a) => !stale && setAttention(a))
      .catch(() => !stale && setAttention(null));
    return () => {
      stale = true;
    };
  }, [project.id]);

  const shown = summary?.project_id === project.id ? summary : null;
  const conflicts = attention?.project_id === project.id ? attention.conflicts : 0;

  const stages: StageLabel[] | null = shown && [
    {
      label: "Collect",
      href: "/messages",
      colorClass: "text-collect",
      count: shown.messages,
      unit: "messages",
      note: plural(shown.messages, "message imported", "messages imported"),
    },
    {
      label: "Refine",
      href: "/requirements",
      colorClass: "text-refine",
      count: shown.requirements,
      unit: "requirements",
      note: `${plural(shown.requirements, "requirement", "requirements")}, ${shown.approved} approved`,
    },
    {
      label: "Deliver",
      href: "/tasks",
      colorClass: "text-deliver",
      count: shown.tasks,
      unit: "tasks",
      note: plural(shown.tasks, "task created", "tasks created"),
    },
    {
      label: "Trace",
      href: "/traceability",
      colorClass: "text-trace",
      count: shown.traced,
      unit: "traced",
      note: "approved, linked to code",
    },
  ];

  const blocks: SceneBlock[] | null =
    stages && stages.map((s) => ({ label: s.label, count: s.count, unit: s.unit, alert: s.label === "Refine" && conflicts > 0 }));

  return (
    <GlassCard padding="px-8 pt-7 pb-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold text-ink">Requirement lifecycle</h2>
        <span className="text-sm text-muted">Block height = items in each stage</span>
      </div>

      {stages && blocks ? (
        <>
          <LifecycleScene key={project.id} blocks={blocks} />
          <div className="mx-auto mt-2 grid w-full max-w-[1040px] grid-cols-2 gap-5 text-center sm:grid-cols-4">
            {stages.map((s, i) => (
              <div key={s.label} className={labelClass} style={{ animationDelay: `${0.5 + i * 0.1}s` }}>
                <Link href={s.href} className="group block rounded-md text-ink no-underline">
                  <div className="text-[40px] leading-[1.1] font-semibold tabular-nums">{s.count}</div>
                  <div className={`mt-1 text-lg font-medium ${s.colorClass} group-hover:underline`}>{s.label}</div>
                  <div className="mt-1 text-[15px] text-muted">{s.note}</div>
                </Link>
                {s.label === "Refine" && conflicts > 0 && (
                  <Link
                    href="/requirements"
                    className="mt-2 inline-block rounded-[6px] bg-danger-soft px-2.5 py-1 text-sm text-danger hover:underline"
                  >
                    {conflicts} {plural(conflicts, "possible conflict", "possible conflicts")}
                  </Link>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <Skeleton className="mx-auto mt-6 max-w-[1040px]" height={300} />
      )}
    </GlassCard>
  );
}

type AttentionItem = {
  key: string;
  project: Project;
  severity: string;
  tone: BadgeTone;
  tag: string;
  text: string;
  href: string;
};

// What needs a person across all projects. An item whose data could not be read is left out.
async function attentionFor(project: Project): Promise<AttentionItem[]> {
  let counts: ProjectAttention;
  try {
    counts = await getProjectAttention(project.id);
  } catch {
    return [];
  }
  const items: AttentionItem[] = [];
  const add = (key: string, count: number, tag: string, text: string, href: string, tone: BadgeTone) => {
    if (count > 0) {
      const severity = tone === "danger" ? "High" : "Medium";
      items.push({ key: `${project.id}-${key}`, project, severity, tone, tag: `${count} ${tag}`, text, href });
    }
  };
  const { conflicts, questions_shared, tasks_need_review, approved_untested } = counts;
  add(
    "conflicts",
    conflicts,
    plural(conflicts, "conflict", "conflicts"),
    plural(conflicts, "Possible conflict between requirements", "Possible conflicts between requirements"),
    "/requirements",
    "danger",
  );
  add(
    "questions",
    questions_shared,
    plural(questions_shared, "question", "questions"),
    "Clarifications waiting for the client",
    "/clarifications",
    "warning",
  );
  add(
    "tasks",
    tasks_need_review,
    plural(tasks_need_review, "task", "tasks"),
    plural(tasks_need_review, "Task needs review", "Tasks need review"),
    "/tasks",
    "warning",
  );
  add(
    "untested",
    approved_untested,
    plural(approved_untested, "req", "reqs"),
    "Approved without test cases",
    "/test-cases",
    "warning",
  );
  return items;
}

function NeedsAttention({ projects }: { projects: Project[] }) {
  const [items, setItems] = useState<AttentionItem[] | null>(null);
  const ids = projects.map((p) => p.id).join(",");

  useEffect(() => {
    let stale = false;
    Promise.all(projects.map(attentionFor)).then((lists) => {
      if (!stale) setItems(lists.flat());
    });
    return () => {
      stale = true;
    };
    // Reload only when the set of projects changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  // With several projects, each row names its project
  const several = projects.length > 1;

  return (
    <GlassCard padding="px-7 py-6">
      <h2 className="mb-2.5 text-lg font-semibold text-ink">Needs attention</h2>
      {items === null ? (
        <div className="space-y-3 py-1">
          <Skeleton height={20} />
          <Skeleton height={20} />
          <Skeleton height={20} width="70%" />
        </div>
      ) : items.length === 0 ? (
        <p className="px-2.5 py-3 text-[15px] text-muted">Nothing needs attention right now.</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                onClick={() => setSelectedProject(item.project.id)}
                className="flex items-center gap-3.5 rounded-md px-2.5 py-3 text-ink transition-colors hover:bg-white/[0.08]"
              >
                <StatusText tone={item.tone} className="w-16 shrink-0">
                  {item.severity}
                </StatusText>
                <IdTag className="shrink-0 text-sm!">{item.tag}</IdTag>
                <span className="min-w-0 flex-1 truncate text-base">{item.text}</span>
                {several && <span className="max-w-40 shrink-0 truncate text-sm text-muted">{item.project.name}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}

const VERDICT_TONES: Record<Verdict, string> = {
  not_ready: "text-danger",
  needs_attention: "text-warn",
  ready_to_review: "text-ok",
};

// The selected project's latest release readiness report, in cautious words
function ReleaseReadiness({ project }: { project: Project }) {
  const [latest, setLatest] = useState<{ projectId: number; report: ReportListItem | null } | null>(null);

  useEffect(() => {
    let stale = false;
    listReports(project.id)
      .then((list) => !stale && setLatest({ projectId: project.id, report: list[0] ?? null }))
      .catch(() => !stale && setLatest({ projectId: project.id, report: null }));
    return () => {
      stale = true;
    };
  }, [project.id]);

  const shown = latest?.projectId === project.id ? latest : null;
  const report = shown?.report ?? null;

  let detail = "";
  if (report) {
    const parts = [`${report.open_high} open high ${plural(report.open_high, "finding", "findings")}`];
    if (report.open_medium > 0) parts.push(`${report.open_medium} medium`);
    detail = `${parts.join(", ")}. This is not proof the release is safe.`;
  }

  return (
    <GlassCard padding="px-7 py-6" className="flex flex-col gap-2.5">
      <h2 className="text-lg font-semibold text-ink">Release readiness</h2>
      {shown === null ? (
        <>
          <Skeleton width={140} height={30} />
          <Skeleton height={40} />
        </>
      ) : report ? (
        <>
          <div className={`text-[26px] font-semibold ${VERDICT_TONES[report.verdict]}`}>{report.verdict_label}</div>
          <p className="text-[15px] leading-normal text-muted">{detail}</p>
          <Link href="/reports" className="mt-auto text-[15px] font-medium text-accent hover:underline">
            Open report →
          </Link>
        </>
      ) : (
        <>
          <div className="text-[26px] font-semibold text-muted">No report yet</div>
          <p className="text-[15px] leading-normal text-muted">
            Create one from the latest change detection on the Reports page.
          </p>
          <Link href="/reports" className="mt-auto text-[15px] font-medium text-accent hover:underline">
            Go to Reports →
          </Link>
        </>
      )}
    </GlassCard>
  );
}

"use client";

// Tasks page (Step 9): approved requirements grouped into task groups (by module, or similar requirements the AI
// named), one task each, with an AI-suggested assignee and its reason. Nothing is assigned until the lead accepts
// or picks someone. Export as CSV; "Push to Jira" creates issues only from its dialog.
// Layout from docs/design/Tasks.html: header actions, workload cards, one glass section per group.

import Link from "next/link";
import { useEffect, useState } from "react";
import { ToastStack, useToasts } from "@/components/Toast";
import { ModelBadge } from "@/components/requirements/labels";
import {
  ErrorBanner,
  NoticeBanner,
  PageHeader,
  Skeleton,
  errorText,
  ghostButton,
  inputClass,
  primaryButton,
} from "@/components/ui";
import {
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  acceptAllSuggestions,
  acceptSuggestion,
  assignTask,
  groupRequirements,
  listTasks,
  markTaskReviewed,
  rejectSuggestion,
  renameTaskGroup,
  suggestAgain,
  suggestAssignees,
  taskExportUrl,
  updateTask,
  type JiraPushResult,
  type TaskBoard,
  type TaskFilters,
  type TaskGroup,
} from "@/lib/api";
import JiraPushDialog from "./JiraPushDialog";
import TaskRow, { type TaskActions } from "./TaskRow";
import WorkloadSummary from "./WorkloadSummary";

// Shown as a small label beside the group name, not a badge
const KIND_LABELS: Record<TaskGroup["kind"], string> = {
  module: "Module",
  cluster: "Similar requirements",
  unmatched: "Other",
};

// Group names take the stage colours in turn, as in the mockup
const GROUP_COLORS = ["text-refine", "text-deliver", "text-trace", "text-collect"];

const smallGhost = `${ghostButton} px-3! py-1.5! text-sm`;

export default function TasksView({ projectId }: { projectId: string }) {
  const [filters, setFilters] = useState<TaskFilters>({ member_id: "", status: "", module: "", needs_review: false });
  const [result, setResult] = useState<{ data?: TaskBoard; error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [working, setWorking] = useState<string | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [pushing, setPushing] = useState(false);
  const { toasts, show, dismiss } = useToasts();

  useEffect(() => {
    let cancelled = false;
    listTasks(projectId, filters)
      .then((data) => !cancelled && setResult({ data }))
      .catch((err) => !cancelled && setResult({ error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [projectId, filters, reload]);

  async function act(label: string, action: () => Promise<void>) {
    if (working) return;
    setWorking(label);
    try {
      await action();
      setReload((n) => n + 1);
    } catch (err) {
      show("error", errorText(err));
    } finally {
      setWorking(null);
    }
  }

  const group = () =>
    act("group", async () => {
      const res = await groupRequirements(projectId);
      setNotices(res.notices);
      if (res.created_tasks > 0) {
        const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
        show(
          "info",
          `${plural(res.created_tasks, "new task")}, ${plural(res.created_groups, "new group")}, ` +
            `${plural(res.suggested, "assignee suggestion")}.`,
        );
      }
    });

  const suggestAll = () =>
    act("suggest", async () => {
      const res = await suggestAssignees(projectId);
      setNotices(res.notices);
      show("info", `${res.suggested} suggestion${res.suggested === 1 ? "" : "s"} made.`);
    });

  const acceptAll = () =>
    act("accept-all", async () => {
      const res = await acceptAllSuggestions(projectId);
      const skipped = res.skipped_needs_review
        ? ` ${res.skipped_needs_review} skipped because they need review first.`
        : "";
      show("info", `${res.accepted} suggestion${res.accepted === 1 ? "" : "s"} accepted.${skipped}`);
    });

  const actions: TaskActions = {
    accept: (t) => void act(`task-${t.id}`, async () => void (await acceptSuggestion(projectId, t.id))),
    reject: (t) => void act(`task-${t.id}`, async () => void (await rejectSuggestion(projectId, t.id))),
    suggest: (t) => void act(`task-${t.id}`, async () => void (await suggestAgain(projectId, t.id))),
    assign: (t, memberId) => void act(`task-${t.id}`, async () => void (await assignTask(projectId, t.id, memberId))),
    setStatus: (t, status) => void act(`task-${t.id}`, async () => void (await updateTask(projectId, t.id, { status }))),
    move: (t, groupId) => void act(`task-${t.id}`, async () => void (await updateTask(projectId, t.id, { group_id: groupId }))),
    reviewed: (t) => void act(`task-${t.id}`, async () => void (await markTaskReviewed(projectId, t.id))),
  };

  function pushed(res: JiraPushResult) {
    setPushing(false);
    if (res.pushed.length) {
      show("info", `Created ${res.pushed.map((p) => `${p.key} (${p.code})`).join(", ")} in Jira.`);
    }
    if (res.error) show("error", `Jira: ${res.error}`);
    else if (!res.pushed.length) show("info", "Nothing was sent to Jira.");
    setReload((n) => n + 1);
  }

  const board = result?.data;
  const busy = working !== null;

  const header = (
    <PageHeader
      crumbs={["Project", "Deliver", "Tasks"]}
      title="Tasks"
      description="Approved requirements grouped by module, with a suggested person for each."
      actions={
        <>
          <a href={taskExportUrl(projectId)} download className={ghostButton}>
            Export CSV
          </a>
          <button type="button" onClick={() => setPushing(true)} disabled={busy || !board} className={ghostButton}>
            Push to Jira
          </button>
          <button type="button" onClick={() => void group()} disabled={busy || !board} className={primaryButton}>
            {working === "group" ? "Grouping…" : "Group and generate"}
          </button>
        </>
      }
    />
  );

  if (result?.error) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorBanner message={`Could not load tasks: ${result.error}`} />
      </div>
    );
  }
  if (!board) {
    return (
      <div className="space-y-6">
        {header}
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} height={124} className="rounded-[14px]!" />
          ))}
        </div>
        <Skeleton height={220} className="rounded-[14px]!" />
      </div>
    );
  }

  const members = board.workload.map((w) => w.member);
  const allTasks = board.groups.flatMap((g) => g.tasks);
  const pending = allTasks.filter((t) => t.assignee === null && t.suggestion?.status === "suggested").length;
  const filtered = Boolean(filters.member_id || filters.status || filters.module || filters.needs_review);
  // Row animation delays run on across the groups
  const offsets = board.groups.map((_, i) => board.groups.slice(0, i).reduce((n, g) => n + g.tasks.length, 0));

  return (
    <div className="space-y-6">
      {header}

      {notices.map((n) => (
        <NoticeBanner key={n} message={n} />
      ))}

      <WorkloadSummary workload={board.workload} projectId={projectId} />

      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by member"
          value={filters.member_id}
          onChange={(e) => setFilters((f) => ({ ...f, member_id: e.target.value }))}
          className={`${inputClass} w-auto`}
        >
          <option value="">All members</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as TaskFilters["status"] }))}
          className={`${inputClass} w-auto`}
        >
          <option value="">All statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TASK_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by module"
          value={filters.module}
          onChange={(e) => setFilters((f) => ({ ...f, module: e.target.value }))}
          className={`${inputClass} w-auto`}
        >
          <option value="">All modules</option>
          {board.modules.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <label
          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-sm transition-colors ${
            filters.needs_review
              ? "border-transparent bg-white/[0.14] text-[#F3F5FA]"
              : "border-[rgba(220,224,232,.18)] text-ink-2 hover:bg-white/[0.06]"
          }`}
        >
          <input
            type="checkbox"
            checked={Boolean(filters.needs_review)}
            onChange={(e) => setFilters((f) => ({ ...f, needs_review: e.target.checked }))}
            className="size-4 accent-deliver"
          />
          Needs review
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={() => void suggestAll()} disabled={busy} className={smallGhost}>
            {working === "suggest" ? "Suggesting…" : "Suggest assignees"}
          </button>
          <button type="button" onClick={() => void acceptAll()} disabled={busy || pending === 0} className={smallGhost}>
            {working === "accept-all" ? "Accepting…" : `Accept all suggestions${pending ? ` (${pending})` : ""}`}
          </button>
        </div>
      </div>
      <p className="-mt-3 max-w-3xl text-xs text-muted">
        Suggestions come from matching task words to member skills and from current workload. They are only
        suggestions: a task is assigned when you accept one or pick someone. Tasks that need review are left out of
        &quot;Accept all&quot;.
      </p>

      {board.total_tasks === 0 ? (
        <p className="glass-flat px-6 py-5 text-sm text-ink-2">
          No tasks yet. Approve requirements on the{" "}
          <Link href="/requirements" className="font-medium text-accent hover:underline">
            Requirements
          </Link>{" "}
          page, then press &quot;Group and generate&quot;.
        </p>
      ) : board.groups.length === 0 && filtered ? (
        <p className="glass-flat px-6 py-5 text-sm text-ink-2">Nothing matches these filters.</p>
      ) : (
        <ul className="space-y-6">
          {board.groups.map((g, i) => (
            <GroupSection
              key={g.id}
              group={g}
              color={GROUP_COLORS[i % GROUP_COLORS.length]}
              offset={offsets[i]}
              groups={board.groups}
              members={members}
              busy={busy}
              actions={actions}
              onRename={(name) => act(`group-${g.id}`, async () => void (await renameTaskGroup(projectId, g.id, name)))}
            />
          ))}
        </ul>
      )}

      {pushing && (
        <JiraPushDialog projectId={projectId} board={board} onClose={() => setPushing(false)} onDone={pushed} />
      )}
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

// One group as a glass section (no backdrop blur: a group can hold many tasks)
function GroupSection({
  group: g,
  color,
  offset,
  groups,
  members,
  busy,
  actions,
  onRename,
}: {
  group: TaskGroup;
  color: string;
  offset: number;
  groups: TaskGroup[];
  members: { id: number; name: string }[];
  busy: boolean;
  actions: TaskActions;
  onRename: (name: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(g.name);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed && trimmed !== g.name) await onRename(trimmed);
    setEditing(false);
  }

  return (
    <li className="glass-flat px-3.5 pt-5 pb-2.5" aria-label={g.name}>
      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1 px-4 pb-2">
        {editing ? (
          <form onSubmit={(e) => void save(e)} className="flex items-center gap-2">
            <input
              aria-label="Group name"
              autoFocus
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`${inputClass} w-64 py-1`}
            />
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-accent-soft"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setName(g.name);
                setEditing(false);
              }}
              className="rounded-md px-2 py-1 text-xs text-ink-2 hover:bg-subtle"
            >
              Cancel
            </button>
          </form>
        ) : (
          <h2 className={`text-lg font-semibold ${color}`}>{g.name}</h2>
        )}
        {g.reason && <span className="text-sm text-muted">{g.reason}</span>}
        <span className="ml-auto flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted">
          <span>{KIND_LABELS[g.kind]}</span>
          {g.kind === "cluster" &&
            (g.origin === "user" ? (
              <span>Named by you</span>
            ) : g.ai_model === "rule-based" ? (
              <ModelBadge model={g.ai_model} />
            ) : (
              <span className="flex items-center gap-1">
                AI-named <ModelBadge model={g.ai_model} />
              </span>
            ))}
          <span className="font-mono">
            {g.tasks.length} task{g.tasks.length === 1 ? "" : "s"}
          </span>
          {!editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={busy}
              className="rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-accent-soft disabled:opacity-50"
            >
              Rename
            </button>
          )}
        </span>
      </div>
      <ul>
        {g.tasks.map((t, i) => (
          <TaskRow
            key={t.id}
            task={t}
            index={offset + i}
            members={members}
            groups={groups}
            busy={busy}
            actions={actions}
          />
        ))}
      </ul>
    </li>
  );
}

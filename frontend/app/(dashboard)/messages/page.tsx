"use client";

// Messages page, laid out as in docs/design/Messages.html: header with Sync now and Extract requirements, a status
// card per connected channel, the search and filter row, then the list (time, source, author, message and what
// extraction found in it). Voice notes show their transcript with a player and Re-transcribe.

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import NoProjectSelected from "@/components/NoProjectSelected";
import { sourceLabel } from "@/components/SourceBadge";
import { ToastStack, useToasts } from "@/components/Toast";
import VoiceNote from "@/components/VoiceNote";
import {
  ErrorBanner,
  IdTag,
  NoticeBanner,
  PageHeader,
  Skeleton,
  errorText,
  ghostButton,
  primaryButton,
} from "@/components/ui";
import {
  API_SOURCES,
  MESSAGE_SOURCES,
  SIMILARITY_UNAVAILABLE,
  deleteMessage,
  extractRequirements,
  listMessages,
  listRequirements,
  listSources,
  syncSource,
  type ExtractResult,
  type Message,
  type MessageFilters,
  type MessagePage,
  type Requirement,
  type Source,
} from "@/lib/api";
import { markMessagesSeenNow } from "@/lib/newMessages";
import { useSelectedProject } from "@/lib/selectedProject";

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 350;
// While voice notes on the page wait for transcription, the page is refreshed this often
const VOICE_REFRESH_MS = 5000;
// Filters kept in the URL, so a filtered view can be reloaded or shared
const FILTER_KEYS = ["source", "author", "q", "date_from", "date_to"] as const;
// A channel that is an issue key (Jira: SCRUM-8) is shown as an ID tag
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
// Time · Source · Author · Message · Delete
const ROW_GRID = "md:grid-cols-[150px_150px_130px_minmax(0,1fr)_32px]";
// Filter chips: bordered; a chip with a value (and the source chip) gets the light fill of the mockup's active chip
const CHIP =
  "rounded-lg border px-3.5 py-2 text-sm outline-none transition-colors focus-within:border-accent focus:border-accent";
const chipClass = (active: boolean) =>
  `${CHIP} ${active ? "border-transparent bg-white/[0.14] text-ink" : "border-line bg-transparent text-ink-2"}`;

export default function MessagesPage() {
  return (
    // useSearchParams needs a Suspense boundary
    <Suspense fallback={<MessagesHeader />}>
      <MessagesForSelectedProject />
    </Suspense>
  );
}

// MessagesView draws its own header with the count and actions; this one is for the moments without it
function MessagesHeader() {
  return (
    <PageHeader
      crumbs={["Project", "Collect", "Messages"]}
      title="Messages"
      description="All imported client messages of the selected project."
    />
  );
}

function MessagesForSelectedProject() {
  const projectId = useSelectedProject();
  return projectId ? (
    <MessagesView key={projectId} projectId={projectId} />
  ) : (
    <>
      <MessagesHeader />
      <NoProjectSelected />
    </>
  );
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function MessagesView({ projectId }: { projectId: string }) {
  // Opening the page clears the "new messages" badge in the menu
  useEffect(() => {
    markMessagesSeenNow(projectId).catch(() => undefined);
  }, [projectId]);

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toasts, show, dismiss } = useToasts();

  const filters: MessageFilters = {
    ...Object.fromEntries(FILTER_KEYS.map((k) => [k, searchParams.get(k) ?? ""])),
    page: Math.max(1, Number(searchParams.get("page")) || 1),
    page_size: PAGE_SIZE,
  };
  // Bumping `reload` fetches the current page again (after a delete, a sync or an extraction)
  const [reload, setReload] = useState(0);
  const queryKey = `${projectId}?${searchParams.toString()}#${reload}`;

  // Text boxes update the URL after a short pause in typing
  const [authorText, setAuthorText] = useState(filters.author ?? "");
  const [searchText, setSearchText] = useState(filters.q ?? "");

  const [result, setResult] = useState<{ key: string; data?: MessagePage; error?: string } | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState("");
  // Channel status cards and "what was extracted": read with every reload, failures leave them out
  const [sources, setSources] = useState<Source[] | null>(null);
  const [requirements, setRequirements] = useState<Requirement[] | null>(null);
  const [syncing, setSyncing] = useState(false);

  function updateUrl(changes: Record<string, string | number>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value === "" || value === 1) params.delete(key);
      else params.set(key, String(value));
    }
    if (!("page" in changes)) params.delete("page"); // a new filter starts at page 1
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      const author = authorText.trim();
      const q = searchText.trim();
      if (author !== (searchParams.get("author") ?? "") || q !== (searchParams.get("q") ?? "")) {
        updateUrl({ author, q });
      }
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to typing
  }, [authorText, searchText]);

  useEffect(() => {
    let cancelled = false;
    listMessages(projectId, filters)
      .then((data) => !cancelled && setResult({ key: queryKey, data }))
      .catch((err) => !cancelled && setResult({ key: queryKey, error: errorText(err) }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey covers projectId and all filters
  }, [queryKey]);

  useEffect(() => {
    let cancelled = false;
    listSources(projectId)
      .then((list) => !cancelled && setSources(list))
      .catch(() => !cancelled && setSources((prev) => prev ?? []));
    listRequirements(projectId)
      .then((list) => !cancelled && setRequirements(list))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId, reload]);

  const loading = result?.key !== queryKey;
  const data = result?.data;
  const waitingForVoice = !!data?.items.some(
    (m) => m.transcript_status === "pending" || m.transcript_status === "transcribing",
  );

  // Quietly fetch the page again while voice notes are being transcribed, so transcripts appear on their own
  useEffect(() => {
    if (!waitingForVoice || loading) return;
    const timer = setTimeout(() => {
      listMessages(projectId, filters)
        .then((fresh) => setResult((prev) => (prev?.key === queryKey ? { key: queryKey, data: fresh } : prev)))
        .catch(() => undefined);
    }, VOICE_REFRESH_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey covers projectId and all filters
  }, [waitingForVoice, loading, queryKey, data]);
  const hasFilters = FILTER_KEYS.some((k) => searchParams.get(k));

  // Requirements per message (merged ones are counted on the requirement they were merged into)
  const extracted = useMemo(() => {
    if (!requirements) return null;
    const byMessage = new Map<number, { count: number; withFindings: number }>();
    for (const r of requirements) {
      if (r.merged_into_id !== null) continue;
      for (const id of new Set(r.sources.map((s) => s.message_id))) {
        const entry = byMessage.get(id) ?? { count: 0, withFindings: 0 };
        entry.count += 1;
        if (r.open_findings > 0) entry.withFindings += 1;
        byMessage.set(id, entry);
      }
    }
    return byMessage;
  }, [requirements]);

  const channels = sources?.filter((s) => (API_SOURCES as readonly string[]).includes(s.type)) ?? null;
  const syncable = channels?.filter((s) => !s.needs_auth) ?? [];

  function clearFilters() {
    setAuthorText("");
    setSearchText("");
    router.replace(pathname, { scroll: false });
  }

  // Sync now: each connected channel in turn, as its Sync button on the Sources page does
  async function syncAll() {
    if (syncing || syncable.length === 0) return;
    setSyncing(true);
    let imported = 0;
    const failed: string[] = [];
    for (const s of syncable) {
      try {
        imported += (await syncSource(projectId, s.id)).imported;
      } catch (err) {
        failed.push(`${s.display_name}: ${errorText(err)}`);
      }
    }
    setSyncing(false);
    setReload((n) => n + 1);
    const done = `Synced ${plural(syncable.length - failed.length, "channel")}: ${plural(imported, "new message")}.`;
    if (failed.length) show("error", `${done} Could not sync ${failed.join("; ")}`);
    else show("info", done);
  }

  const extraction = useExtraction(projectId, () => setReload((n) => n + 1));

  async function handleDelete(m: Message) {
    const text = m.kind === "voice" && !m.text ? `Voice note ${m.voice?.filename ?? ""}`.trim() : m.text;
    const preview = text.length > 80 ? `${text.slice(0, 80)}...` : text;
    if (!confirm(`Delete this message permanently? This cannot be undone.\n\n"${preview}"`)) return;
    setDeletingId(m.id);
    setDeleteError("");
    try {
      await deleteMessage(projectId, m.id);
      // Last message on a later page: go back one page, otherwise reload this one
      if (data && data.items.length === 1 && data.page > 1) updateUrl({ page: data.page - 1 });
      else setReload((n) => n + 1);
    } catch (err) {
      setDeleteError(errorText(err));
    } finally {
      setDeletingId(null);
    }
  }

  function toggle(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-[22px]">
      <PageHeader
        crumbs={["Project", "Collect", "Messages"]}
        title="Messages"
        description={
          data
            ? hasFilters
              ? `${plural(data.total, "client message")} ${data.total === 1 ? "matches" : "match"} these filters.`
              : `${plural(data.total, "client message")} from your connected channels and uploads.`
            : "All imported client messages of the selected project."
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void syncAll()}
              disabled={syncing || syncable.length === 0}
              title={channels && syncable.length === 0 ? "Connect a channel on the Sources page first" : undefined}
              className={ghostButton}
            >
              {syncing ? "Syncing..." : "Sync now"}
            </button>
            <button
              type="button"
              onClick={() => void extraction.run()}
              disabled={extraction.running}
              className={primaryButton}
            >
              {extraction.running ? "Extracting..." : "Extract requirements"}
            </button>
          </>
        }
      />

      <div className="-mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-muted">
        <label className="flex items-center gap-2 text-ink-2">
          <input
            type="checkbox"
            checked={extraction.includeProcessed}
            onChange={(e) => extraction.setIncludeProcessed(e.target.checked)}
            disabled={extraction.running}
            className="accent-accent"
          />
          Include already processed messages
        </label>
        <span>
          {extraction.running
            ? "The AI is reading the messages. This can take a minute..."
            : "The AI reads new messages and suggests requirements for you to review."}
        </span>
        <span className="lg:ml-auto">
          <Link href="/sources" className="text-accent hover:underline">
            Upload chat exports or files
          </Link>{" "}
          on the Sources page
        </span>
      </div>

      <ExtractionResult error={extraction.error} result={extraction.result} />

      <ChannelCards channels={channels} syncingAll={syncing} />

      <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2.5">
        <label className="flex min-w-[16rem] flex-1 items-center gap-2.5 rounded-lg border border-line bg-white/[0.04] px-3.5 py-2.5 transition-colors focus-within:border-accent">
          <span className="text-sm text-muted">Search</span>
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="e.g. delivery"
            maxLength={200}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
          />
        </label>
        <label htmlFor="f-source" className="sr-only">
          Source
        </label>
        <select
          id="f-source"
          value={filters.source}
          onChange={(e) => updateUrl({ source: e.target.value })}
          className={chipClass(true)}
        >
          <option value="">All sources</option>
          {MESSAGE_SOURCES.map((s) => (
            <option key={s} value={s}>
              {sourceLabel(s)}
            </option>
          ))}
        </select>
        <label htmlFor="f-author" className="sr-only">
          Author
        </label>
        <input
          id="f-author"
          value={authorText}
          onChange={(e) => setAuthorText(e.target.value)}
          placeholder="Any author"
          maxLength={200}
          className={`${chipClass(!!authorText)} w-36 placeholder:text-ink-2`}
        />
        <label className={`${chipClass(!!filters.date_from)} flex items-center gap-2 py-[7px]`}>
          <span className="text-muted">From</span>
          <input
            type="date"
            value={filters.date_from}
            onChange={(e) => updateUrl({ date_from: e.target.value })}
            className="bg-transparent outline-none"
          />
        </label>
        <label className={`${chipClass(!!filters.date_to)} flex items-center gap-2 py-[7px]`}>
          <span className="text-muted">To</span>
          <input
            type="date"
            value={filters.date_to}
            onChange={(e) => updateUrl({ date_to: e.target.value })}
            className="bg-transparent outline-none"
          />
        </label>
        <button type="button" onClick={clearFilters} disabled={!hasFilters} className={`${ghostButton} py-2`}>
          Clear
        </button>
      </div>

      {(result?.error || deleteError) && <ErrorBanner message={deleteError || result?.error || ""} />}

      {/* No backdrop blur: the list can be long */}
      <section
        aria-label="Messages"
        className={`glass-flat p-2.5 transition-opacity ${loading && data ? "opacity-60" : ""}`}
      >
        <div aria-hidden="true" className={`hidden gap-4 px-4 py-2.5 text-[13px] text-muted md:grid ${ROW_GRID}`}>
          <span>Time</span>
          <span>Source</span>
          <span>Author</span>
          <span>Message</span>
        </div>
        {!data && loading && (
          <div className="space-y-3 p-4">
            {[0, 1, 2, 3].map((n) => (
              <Skeleton key={n} height={44} />
            ))}
          </div>
        )}
        {data?.items.length === 0 && (
          <p className="px-4 py-6 text-sm text-ink-2">
            {hasFilters ? (
              "No messages match these filters."
            ) : (
              <>
                No messages yet.{" "}
                <Link href="/sources" className="font-medium text-accent hover:underline">
                  Upload chat exports or files
                </Link>{" "}
                or connect a channel on the Sources page.
              </>
            )}
          </p>
        )}
        {data && data.items.length > 0 && (
          <ul>
            {data.items.map((m, i) => (
              <MessageRow
                key={m.id}
                m={m}
                index={i}
                projectId={projectId}
                open={expanded.has(m.id)}
                onToggle={() => toggle(m.id)}
                extracted={extracted}
                deleting={deletingId !== null}
                onDelete={() => void handleDelete(m)}
                onRetried={() => setReload((n) => n + 1)}
              />
            ))}
          </ul>
        )}
      </section>

      {data && data.total > 0 && (
        <Pagination
          page={data.page}
          pageSize={data.page_size}
          total={data.total}
          onPage={(page) => updateUrl({ page })}
        />
      )}
      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function MessageRow({
  m,
  index,
  projectId,
  open,
  onToggle,
  extracted,
  deleting,
  onDelete,
  onRetried,
}: {
  m: Message;
  index: number;
  projectId: string;
  open: boolean;
  onToggle: () => void;
  extracted: Map<number, { count: number; withFindings: number }> | null;
  deleting: boolean;
  onDelete: () => void;
  onRetried: () => void;
}) {
  const sent = new Date(m.sent_at);
  const issueKey = m.channel && ISSUE_KEY.test(m.channel);
  return (
    <li
      style={{ "--rise-delay": `${Math.min(index + 1, 10) * 0.05}s` } as React.CSSProperties}
      className={`rise-in grid gap-x-4 gap-y-1 rounded-[10px] p-4 transition-colors hover:bg-white/[0.08] md:items-start ${ROW_GRID} ${
        m.kind === "voice" ? "bg-collect/[0.08]" : ""
      }`}
    >
      <time dateTime={m.sent_at} title={sent.toLocaleString()} className="text-sm text-muted tabular-nums">
        {sent.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
      </time>
      <div className="min-w-0 text-sm">
        <span className="text-[#7FE3D6]">{sourceLabel(m.source)}</span>
        {m.channel &&
          (issueKey ? (
            <IdTag className="ml-1.5 text-xs! text-muted">{m.channel}</IdTag>
          ) : (
            <p className="mt-0.5 truncate text-xs text-muted" title={m.channel}>
              {m.channel}
            </p>
          ))}
      </div>
      <span className="min-w-0 text-sm break-words text-ink-2">{m.author || <span className="text-muted">—</span>}</span>
      <div className="min-w-0">
        {m.kind === "voice" ? (
          <VoiceNote
            projectId={projectId}
            message={m}
            transcript={<ExpandableText text={m.text} open={open} onToggle={onToggle} />}
            onRetried={onRetried}
          />
        ) : (
          <ExpandableText text={m.text} open={open} onToggle={onToggle} />
        )}
        <ExtractedLine m={m} extracted={extracted} />
      </div>
      <div className="md:text-right">
        <button
          type="button"
          onClick={onDelete}
          disabled={deleting}
          title="Delete message"
          aria-label="Delete message"
          className="rounded-md p-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-40"
        >
          <TrashIcon />
        </button>
      </div>
    </li>
  );
}

// What extraction found in the message: "2 requirements extracted", "Not processed yet" or "No requirements found"
function ExtractedLine({
  m,
  extracted,
}: {
  m: Message;
  extracted: Map<number, { count: number; withFindings: number }> | null;
}) {
  // A voice note is read once it has a transcript; until then its own line says where it is
  if (m.kind === "voice" && m.transcript_status !== "done") return null;
  const found = extracted?.get(m.id);
  if (found) {
    return (
      <p className="mt-1.5 text-[13px] text-refine">
        {plural(found.count, "requirement")} extracted
        {found.withFindings > 0 &&
          ` · ${found.count === 1 ? "possible problem" : `${found.withFindings} with possible problems`} to check`}
      </p>
    );
  }
  if (!m.requirements_extracted_at) return <p className="mt-1.5 text-[13px] text-warn">Not processed yet</p>;
  return extracted ? <p className="mt-1.5 text-[13px] text-muted">No requirements found</p> : null;
}

function ExpandableText({ text, open, onToggle }: { text: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={open ? "Click to collapse" : "Click to show all"}
      className={`w-full cursor-pointer text-left text-base leading-normal whitespace-pre-line text-ink ${open ? "" : "line-clamp-3"}`}
    >
      {text}
    </button>
  );
}

// One status card per connected channel: teal pulse while syncing, amber when it needs reconnecting or is paused
function ChannelCards({ channels, syncingAll }: { channels: Source[] | null; syncingAll: boolean }) {
  if (channels === null) {
    return (
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} height={76} className="rounded-[14px]!" />
        ))}
      </div>
    );
  }
  if (channels.length === 0) {
    return (
      <p className="glass px-[18px] py-4 text-sm text-ink-2">
        No channels connected.{" "}
        <Link href="/sources" className="text-accent hover:underline">
          Connect Jira, Slack, Telegram, Discord or Gmail
        </Link>{" "}
        on the Sources page to sync messages.
      </p>
    );
  }
  return (
    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      {channels.map((s) => {
        const state = channelState(s, syncingAll);
        return (
          <div key={s.id} className="glass flex min-w-0 flex-col gap-1.5 px-[18px] py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-base font-medium text-ink" title={s.display_name}>
                {s.display_name}
              </span>
              <span className={`flex shrink-0 items-center gap-1.5 text-[13px] ${state.text}`}>
                <span aria-hidden="true" className={`size-2 rounded-full ${state.dot}`} />
                {state.label}
              </span>
            </div>
            <span className="truncate text-[13px] text-muted" title={state.detail}>
              {state.detail}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const COUNT_NOUN: Record<string, string> = { gmail: "email", jira: "issue" };

// Same order of checks as the source cards on the Sources page
function channelState(s: Source, syncingAll: boolean) {
  const count = plural(s.message_count, COUNT_NOUN[s.type] ?? "message");
  const schedule =
    s.auto_sync && s.auto_sync_available && !s.auto_sync_paused ? `Every ${s.sync_interval_minutes} min` : "Manual sync";
  if (s.needs_auth) {
    const reconnect = Boolean(s.last_synced_at || s.sync_error);
    return {
      label: reconnect ? "Needs reconnect" : "Not connected",
      text: "text-warn",
      dot: "bg-warn",
      detail: s.sync_error ?? (reconnect ? "Access expired · reconnect on Sources" : "Connect it on the Sources page"),
    };
  }
  if (s.syncing || syncingAll) {
    return { label: "Syncing", text: "text-collect", dot: "live bg-collect", detail: `${schedule} · ${count}` };
  }
  if (s.auto_sync && s.auto_sync_paused) {
    return {
      label: "Paused",
      text: "text-warn",
      dot: "bg-warn",
      detail: s.sync_error ?? "Auto-sync paused after failed syncs",
    };
  }
  if (s.sync_status === "error") {
    return { label: "Sync failed", text: "text-danger", dot: "bg-danger", detail: s.sync_error ?? count };
  }
  return { label: "Connected", text: "text-ok", dot: "bg-ok", detail: `${schedule} · ${count}` };
}

// Runs AI requirement extraction on messages not read yet (or all again, when asked)
function useExtraction(projectId: string, onDone: () => void) {
  const [running, setRunning] = useState(false);
  const [includeProcessed, setIncludeProcessed] = useState(false);
  const [result, setResult] = useState<ExtractResult | null>(null);
  const [error, setError] = useState("");

  async function run() {
    if (running) return;
    if (
      includeProcessed &&
      !confirm(
        "Read all messages again?\n\nAI suggestions that nobody has reviewed yet are replaced. " +
          "Accepted, edited, rejected and merged requirements are kept.",
      )
    )
      return;
    setRunning(true);
    setError("");
    setResult(null);
    try {
      setResult(await extractRequirements(projectId, { force: includeProcessed }));
      setIncludeProcessed(false);
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRunning(false);
    }
  }

  return { running, includeProcessed, setIncludeProcessed, result, error, run };
}

function ExtractionResult({ error, result }: { error: string; result: ExtractResult | null }) {
  if (error) return <ErrorBanner message={error} />;
  if (!result) return null;
  return (
    <div className="space-y-2">
      {result.notice && <NoticeBanner message={result.notice} detail={result.ai_error} />}
      {result.similarity_unavailable_reason && (
        <NoticeBanner
          message={SIMILARITY_UNAVAILABLE}
          detail={`${result.similarity_unavailable_reason} Duplicates, conflicts and change requests were not looked for.`}
        />
      )}
      <p className="rounded-md border border-ok/25 bg-ok-soft px-3 py-2 text-sm text-ok">
        {result.messages_processed === 0 ? (
          "No new messages to read. Tick “Include already processed messages” to read them again."
        ) : (
          <>
            Read {plural(result.messages_processed, "message")}
            {result.messages_small_talk > 0 && ` (${result.messages_small_talk} only small talk)`},{" "}
            found {plural(result.requirements_created, "new requirement")}.
            {result.messages_remaining > 0 &&
              ` ${plural(result.messages_remaining, "message")} still waiting: click Extract again.`}{" "}
            <Link href="/requirements" className="font-semibold text-ok underline-offset-2 hover:underline">
              View requirements →
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

function Pagination(props: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const { page, pageSize, total, onPage } = props;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const lastPage = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
      <p className="tabular-nums">
        {first <= total ? `${first}–${last}` : "0"} of {total}
      </p>
      <div className="flex items-center gap-2">
        <button onClick={() => onPage(page - 1)} disabled={page <= 1} className={ghostButton}>
          ← Previous
        </button>
        <span className="px-2 tabular-nums">
          Page {page} of {lastPage}
        </span>
        <button onClick={() => onPage(page + 1)} disabled={page >= lastPage} className={ghostButton}>
          Next →
        </button>
      </div>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-4 w-4" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
      />
    </svg>
  );
}

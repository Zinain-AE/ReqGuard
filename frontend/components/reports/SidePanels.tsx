"use client";

// Side panels of the Reports page (Step 12): the list of past reports and the CI key for the GitHub Actions workflow
// (glass cards beside Top findings), and the Post to PR form (shown in a dialog from the header).
// The CI key is shown once when it is made; ReqGuard keeps only a hash and its last 4 characters.

import { useEffect, useState } from "react";
import { Skeleton, dangerButton, errorText, inputClass, primaryButton, secondaryButton } from "@/components/ui";
import {
  ApiError,
  REPORT_TRIGGER_LABELS,
  createCiKey,
  deleteCiKey,
  getCiKey,
  type CiKeyStatus,
  type PullRequestReport,
  type ReportListItem,
} from "@/lib/api";
import { VERDICT_STYLE, shortSha, when } from "./ReportView";

// Card titles as in the mockup
const HEADING = "mb-1.5 flex items-baseline gap-2 px-2.5 text-lg font-semibold text-ink";

export function PastReports({
  reports,
  selected,
  onSelect,
}: {
  reports: ReportListItem[];
  selected: number | null;
  onSelect: (id: number) => void;
}) {
  return (
    <section aria-label="Past reports" className="glass px-4 pt-[18px] pb-2.5">
      <h2 className={HEADING}>
        Past reports <span className="text-sm font-normal text-muted">({reports.length})</span>
      </h2>
      {reports.length === 0 ? (
        <p className="px-2.5 pb-2 text-sm text-ink-2">No reports yet.</p>
      ) : (
        <ul className="max-h-96 overflow-y-auto">
          {reports.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onSelect(r.id)}
                aria-current={r.id === selected ? "true" : undefined}
                className={`w-full rounded-lg px-2.5 py-3 text-left transition-colors hover:bg-white/[0.08] ${
                  r.id === selected ? "bg-white/[0.1]" : ""
                }`}
              >
                <span className="flex items-baseline justify-between gap-3 text-[15px]">
                  <span className="text-ink-2">{when(r.created_at)}</span>
                  <span className={`font-medium ${VERDICT_STYLE[r.verdict].text}`}>{r.verdict_label}</span>
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  #{r.id} · {REPORT_TRIGGER_LABELS[r.trigger]}
                  {r.pr_number ? ` · PR #${r.pr_number}` : ""}
                  {" · "}
                  <span className="font-mono">
                    {r.head_sha ? `${r.base_sha ? `${shortSha(r.base_sha)}..` : ""}${shortSha(r.head_sha)}` : "no commits"}
                  </span>
                </span>
                <span className="block text-xs text-muted">
                  Code H {r.open_high} · M {r.open_medium}
                  {r.requirement_high !== null && ` · Req. H ${r.requirement_high}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PullRequestPanel({
  disabled,
  tokenConfigured,
  onPost,
}: {
  disabled: boolean;
  tokenConfigured: boolean;
  onPost: (prNumber: number) => Promise<PullRequestReport | null>;
}) {
  const [value, setValue] = useState("");
  const [posting, setPosting] = useState(false);
  const [result, setResult] = useState<PullRequestReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const number = Number(value);
  const valid = Number.isInteger(number) && number > 0;

  async function post(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || posting) return;
    setPosting(true);
    setError(null);
    try {
      setResult(await onPost(number));
    } catch (err) {
      setResult(null);
      setError(errorText(err));
    } finally {
      setPosting(false);
    }
  }

  return (
    <form onSubmit={post} aria-label="Post to pull request" className="mt-4 space-y-3">
        <p className="text-sm text-ink-2">
          Analyses the pull request&apos;s base and head commits, stores a report and posts a short summary on it. A
          second post edits the same comment.
        </p>
        <div className="flex gap-2">
          <label htmlFor="pr-number" className="sr-only">
            Pull request number
          </label>
          <input
            id="pr-number"
            inputMode="numeric"
            placeholder="PR number, e.g. 12"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, ""))}
            className={inputClass}
          />
          <button type="submit" disabled={disabled || posting || !valid} className={primaryButton}>
            {posting ? "Posting…" : "Post to PR"}
          </button>
        </div>
        {!tokenConfigured && (
          <p className="text-sm text-warn">GITHUB_TOKEN is not set on the backend, so posting will fail.</p>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
        {result && (
          <p className="text-sm text-ink-2">
            {result.updated ? "Comment updated" : "Comment posted"} on{" "}
            <a href={result.comment_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              PR #{result.report.content.range.pr_number}
            </a>
            .
          </p>
        )}
    </form>
  );
}

export function CiKeyPanel({ projectId }: { projectId: string }) {
  const [status, setStatus] = useState<CiKeyStatus | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getCiKey(projectId)
      .then((s) => !cancelled && setStatus(s))
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  async function act(action: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : errorText(err));
    } finally {
      setWorking(false);
    }
  }

  const create = () =>
    void act(async () => {
      if (status?.exists && !window.confirm("Make a new key? The current key stops working.")) return;
      const created = await createCiKey(projectId);
      setNewKey(created.key);
      setCopied(false);
      setStatus({ exists: true, hint: created.hint, created_at: created.created_at, last_used_at: null });
    });

  const revoke = () =>
    void act(async () => {
      if (!window.confirm("Delete the CI key? The GitHub Actions workflow stops working.")) return;
      await deleteCiKey(projectId);
      setNewKey(null);
      setStatus({ exists: false, hint: null, created_at: null, last_used_at: null });
    });

  async function copy() {
    if (!newKey) return;
    try {
      await navigator.clipboard.writeText(newKey);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-label="CI key" className="glass px-4 pt-[18px] pb-4">
      <h2 className={HEADING}>GitHub Actions key</h2>
      <div className="space-y-2.5 px-2.5 text-sm">
        <p className="text-[13px] text-muted">
          Lets a workflow in the repository call ReqGuard on each pull request. Store it as the secret{" "}
          <code className="font-mono text-ink-2">REQGUARD_KEY</code>; see docs/examples/reqguard-pr.yml.
        </p>
        {status === null && !error && <Skeleton width={180} height={14} />}
        {status?.exists && (
          <p className="text-[13px] text-ink-2">
            Key ending in <span className="font-mono text-ink">…{status.hint}</span>
            {status.created_at && <> · made {when(status.created_at)}</>}
            {" · "}
            {status.last_used_at ? `last used ${when(status.last_used_at)}` : "not used yet"}
          </p>
        )}
        {newKey && (
          <div className="space-y-1.5 rounded-lg border border-warn/30 bg-warn/10 p-2.5">
            <p className="text-xs text-warn">Copy it now: it is not shown again.</p>
            <code className="block font-mono text-xs break-all text-ink">{newKey}</code>
            <button type="button" onClick={() => void copy()} className={secondaryButton}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
        {error && <p className="text-[13px] text-danger">{error}</p>}
        {status && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={create} disabled={working} className={secondaryButton}>
              {status.exists ? "Make a new key" : "Make a key"}
            </button>
            {status.exists && (
              <button type="button" onClick={revoke} disabled={working} className={dangerButton}>
                Delete key
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

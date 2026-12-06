"use client";

// The client answers the team's questions here, on a phone or a computer, without an account.
// Answers are sent exactly as typed (English, Bangla or Banglish). The link works once.

import { useEffect, useState } from "react";
import { ShieldIcon } from "@/components/AuthShell";
import { Skeleton } from "@/components/ui";
import { stageVars } from "@/lib/stages";
import {
  ApiError,
  MAX_ANSWER_CHARS,
  getPublicClarification,
  submitClarificationAnswers,
  type PublicClarification,
} from "@/lib/api";

type State =
  | { kind: "loading" }
  | { kind: "closed"; title: string; message: string }
  | { kind: "form"; data: PublicClarification }
  | { kind: "thanks"; answered: number };

function closedState(err: unknown): State {
  if (err instanceof ApiError && (err.status === 404 || err.status === 410 || err.status === 429)) {
    const title = err.status === 404 ? "Link not found" : err.status === 429 ? "Please wait a moment" : "Link closed";
    return { kind: "closed", title, message: err.message };
  }
  return {
    kind: "closed",
    title: "Something went wrong",
    message: "The page could not be loaded. Please check your connection and try again.",
  };
}

export default function ClarifyForm({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPublicClarification(token)
      .then((data) => !cancelled && setState({ kind: "form", data }))
      .catch((err) => !cancelled && setState(closedState(err)));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const filled = Object.values(answers).filter((text) => text.trim()).length;

  async function submit(data: PublicClarification) {
    if (sending || filled === 0) return;
    setSending(true);
    setError(null);
    try {
      const payload = data.questions
        .filter((q) => answers[q.id]?.trim())
        .map((q) => ({ question_id: q.id, text: answers[q.id] }));
      const { answered } = await submitClarificationAnswers(token, payload);
      setState({ kind: "thanks", answered });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 410 || err.status === 404)) setState(closedState(err));
      else setError(err instanceof ApiError ? err.message : "Your answers could not be sent. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    // A page of its own for the client: no app navigation, the liquid background behind glass cards, Refine blue
    <main style={stageVars("refine")} className="min-h-screen px-4 py-6 text-ink sm:py-12">
      <div className="mx-auto w-full max-w-xl">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line pb-4">
          <span className="flex items-center gap-2.5">
            <ShieldIcon size={20} />
            <span className="text-[17px] font-semibold">ReqGuard</span>
          </span>
          <span className="text-sm text-muted">Questions from your project team</span>
        </header>

        {state.kind === "loading" && (
          <div className="mt-8 space-y-3.5" aria-label="Loading">
            <Skeleton height={30} width="66%" />
            <Skeleton height={130} className="rounded-[14px]!" />
            <Skeleton height={130} className="rounded-[14px]!" />
          </div>
        )}

        {state.kind === "closed" && (
          <section className="glass slide-in mt-8 px-7 py-6">
            <h1 className="text-2xl font-semibold">{state.title}</h1>
            <p className="mt-2 text-base text-ink-2">{state.message}</p>
          </section>
        )}

        {state.kind === "thanks" && (
          <section className="glass slide-in mt-8 px-7 py-6" role="status">
            <h1 className="flex items-center gap-3 text-2xl font-semibold text-ok">
              <span aria-hidden="true" className="size-3 rounded-full bg-ok" />
              Thank you!
            </h1>
            <p className="mt-2 text-base leading-relaxed text-[#D8DCE4]">
              Your {state.answered === 1 ? "answer was" : `${state.answered} answers were`} sent to the team. You can
              close this page.
            </p>
          </section>
        )}

        {state.kind === "form" && (
          <form
            className="mt-6"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(state.data);
            }}
          >
            <h1 className="text-[30px] leading-tight font-semibold">{state.data.project_name}</h1>
            <p className="mt-2 text-base leading-relaxed text-muted">
              The team has a few questions so they build exactly what you need. You can answer in English, বাংলা or
              Banglish, and skip any question you are not sure about. You can send your answers once.
            </p>

            <ol className="mt-6 space-y-3.5">
              {state.data.questions.map((q, index) => (
                <li
                  key={q.id}
                  style={{ "--rise-delay": `${Math.min(index + 1, 10) * 0.05}s` } as React.CSSProperties}
                  className="glass rise-in px-5 py-[18px]"
                >
                  <label htmlFor={`answer-${q.id}`} className="flex gap-3 text-base leading-relaxed text-ink">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-stage-tint text-[13px] font-semibold text-stage"
                    >
                      {index + 1}
                    </span>
                    <span>
                      <span className="sr-only">{index + 1}. </span>
                      {q.text}
                    </span>
                  </label>
                  <textarea
                    id={`answer-${q.id}`}
                    rows={3}
                    maxLength={MAX_ANSWER_CHARS}
                    value={answers[q.id] ?? ""}
                    onChange={(e) => setAnswers((current) => ({ ...current, [q.id]: e.target.value }))}
                    placeholder="Your answer"
                    className="mt-3.5 block w-full rounded-lg border border-line-strong bg-white/[0.04] px-3.5 py-3 text-base text-ink placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none"
                  />
                </li>
              ))}
            </ol>

            {error && (
              <p role="alert" className="mt-4 rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={sending || filled === 0}
              className="mt-6 w-full rounded-lg bg-accent px-4 py-3 text-base font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {sending ? "Sending…" : filled === 0 ? "Send answers" : `Send ${filled} answer${filled === 1 ? "" : "s"}`}
            </button>
            <p className="mt-3 text-center text-[13px] text-muted">
              This link works until {new Date(state.data.expires_at).toLocaleDateString(undefined, { dateStyle: "medium" })}.
            </p>
          </form>
        )}
      </div>
    </main>
  );
}

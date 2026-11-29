// Public landing page. Logged-in users never see it: proxy.ts sends them from "/" to /home.

import Link from "next/link";
import { ShieldIcon } from "@/components/AuthShell";
import { primaryButton, secondaryButton } from "@/components/ui";
import { COURSE, TEAM_MEMBERS } from "@/lib/site";
import { stageVars, type Stage } from "@/lib/stages";

const LIFECYCLE: { stage: Stage; label: string; title: string; points: string[] }[] = [
  {
    stage: "collect",
    label: "Collect",
    title: "Every client message in one place",
    points: [
      "Import from Telegram, Gmail, Slack, Discord and Jira, or upload WhatsApp and Messenger exports",
      "Voice notes are transcribed, in Bangla or English",
    ],
  },
  {
    stage: "refine",
    label: "Refine",
    title: "Requirements you can check",
    points: [
      "Extracted with the client's exact sentence as the source",
      "Validation flags vague wording, missing information, duplicates and possible conflicts",
      "Clarification questions, acceptance criteria and test cases",
    ],
  },
  {
    stage: "deliver",
    label: "Deliver",
    title: "From approval to tasks",
    points: [
      "Approved requirements grouped into tasks by module",
      "Suggested assignees by skill and workload",
      "Push tasks to Jira",
    ],
  },
  {
    stage: "trace",
    label: "Trace",
    title: "Linked to code and tests",
    points: [
      "Requirement → code → test links from your GitHub repository",
      "AI suggests links; people confirm them",
      "Coverage per acceptance criterion",
    ],
  },
];

const WORKS_WITH = ["Telegram", "Gmail", "Slack", "Discord", "Jira", "GitHub"];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <ShieldIcon size={22} />
            <span className="text-base font-semibold">ReqGuard</span>
          </Link>
          <nav className="ml-auto flex items-center gap-2">
            <Link href="/login" className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
              Log in
            </Link>
            <Link href="/register" className={primaryButton}>
              Create account
            </Link>
          </nav>
        </div>
      </header>

      <main className="paper flex-1">
        {/* Hero */}
        <section className="mx-auto w-full max-w-6xl px-4 pt-16 pb-14 sm:px-6 sm:pt-24">
          <p className="font-mono text-xs tracking-wider text-ink-2 uppercase">Requirements engineering workbench</p>
          <h1 className="mt-3 max-w-3xl text-4xl leading-tight font-semibold sm:text-5xl">
            ReqGuard: from client chat to traced, tested code.
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-ink-2">
            Turn client messages into validated requirements, test cases and tasks, then trace each one to the code and
            tests in your repository.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/register" className={`${primaryButton} px-4! py-2!`}>
              Get started
            </Link>
            <Link href="/login" className={`${secondaryButton} px-4! py-2!`}>
              Log in
            </Link>
          </div>
        </section>

        {/* Lifecycle */}
        <section aria-labelledby="lifecycle-title" className="mx-auto w-full max-w-6xl px-4 pb-14 sm:px-6">
          <h2 id="lifecycle-title" className="font-mono text-xs tracking-wider text-ink-2 uppercase">
            The lifecycle
          </h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {LIFECYCLE.map((step, i) => (
              <li
                key={step.stage}
                style={stageVars(step.stage)}
                className="flex flex-col rounded-md border border-line border-t-[3px] border-t-stage bg-panel"
              >
                <div className="bg-stage-tint px-4 py-3">
                  <p className="font-mono text-[11px] font-semibold tracking-wider text-stage uppercase">
                    {String(i + 1).padStart(2, "0")} · {step.label}
                    {i < LIFECYCLE.length - 1 && (
                      <span aria-hidden="true" className="ml-1 text-ink-2">
                        →
                      </span>
                    )}
                  </p>
                  <h3 className="mt-1 font-semibold text-ink">{step.title}</h3>
                </div>
                <ul className="space-y-2 px-4 py-3 text-sm text-ink-2">
                  {step.points.map((point) => (
                    <li key={point} className="flex gap-2">
                      <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 bg-stage" />
                      {point}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>

        {/* Works with */}
        <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-6">
            <h2 className="font-mono text-xs tracking-wider text-ink-2 uppercase">Works with</h2>
            <ul className="flex flex-wrap gap-2">
              {WORKS_WITH.map((name) => (
                <li key={name} className="rounded-sm border border-line bg-panel px-2 py-0.5 text-sm text-ink">
                  {name}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-panel">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-5 text-sm text-ink-2 sm:px-6">
          <span className="flex items-center gap-2 font-semibold text-ink">
            <ShieldIcon size={16} />
            ReqGuard
          </span>
          <span>{COURSE}</span>
          {TEAM_MEMBERS.length > 0 && <span>Team: {TEAM_MEMBERS.join(", ")}</span>}
        </div>
      </footer>
    </div>
  );
}

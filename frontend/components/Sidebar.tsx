"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldIcon } from "@/components/AuthShell";
import { getHealth, getMe, listProjects, logout, type Project, type User } from "@/lib/api";
import { useUnseenAnswers } from "@/lib/newAnswers";
import { useUnseenMessages } from "@/lib/newMessages";
import { readSelected, setSelectedProject, useSelectedProject } from "@/lib/selectedProject";

const LINKS = [
  { href: "/projects", label: "Projects" },
  { href: "/sources", label: "Sources" },
  { href: "/messages", label: "Messages" },
  { href: "/requirements", label: "Requirements" },
  { href: "/clarifications", label: "Clarifications" },
  { href: "/test-cases", label: "Test Cases" },
  { href: "/tasks", label: "Tasks" },
  { href: "/repository", label: "Repository" },
  { href: "/traceability", label: "Traceability" },
  { href: "/analysis", label: "Analysis" },
  { href: "/reports", label: "Reports" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const projectId = useSelectedProject();
  const unseen = useUnseenMessages(projectId);
  // Cleared per requirement when its answers are opened, so shown on the page itself too
  const newAnswers = useUnseenAnswers(projectId);

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-panel text-ink">
      <Link href="/projects" className="flex items-center gap-2 px-4 py-4">
        <ShieldIcon size={20} />
        <span className="text-base font-semibold">ReqGuard</span>
      </Link>

      <ProjectPicker />

      <nav className="flex-1 py-1">
        {LINKS.map((link) => {
          const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
          const badge =
            link.href === "/messages" && !active ? unseen : link.href === "/clarifications" ? newAnswers : 0;
          const badgeLabel = link.href === "/messages" ? "new messages" : "new client answers";
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center border-l-2 py-1.5 pr-4 pl-[14px] text-sm ${
                active
                  ? "border-accent font-semibold text-ink"
                  : "border-transparent text-ink-2 hover:bg-subtle hover:text-ink"
              }`}
            >
              {link.label}
              {badge > 0 && (
                <span
                  className="ml-auto text-xs font-medium tabular-nums text-accent"
                  title={link.href === "/messages" ? "New messages from auto-sync" : "New client answers"}
                >
                  {badge > 99 ? "99+" : badge}
                  <span className="sr-only"> {badgeLabel}</span>
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <UserBox />
      <BackendStatus />
    </aside>
  );
}

// Chooses the project that Sources, Messages and the other pages work on.
// Reloads the list on every navigation so new or deleted projects show up.
function ProjectPicker() {
  const pathname = usePathname();
  const selected = useSelectedProject();
  const [projects, setProjects] = useState<Project[] | null>(null);

  useEffect(() => {
    listProjects()
      .then((list) => {
        setProjects(list);
        // Keep the selection valid: drop deleted/foreign projects, pick the first one if none
        const current = readSelected();
        if (!list.some((p) => String(p.id) === current)) setSelectedProject(list[0]?.id ?? null);
      })
      .catch(() => setProjects([]));
  }, [pathname]);

  if (projects === null) return <div className="mx-4 mb-3 h-[52px]" />;

  if (projects.length === 0) {
    return (
      <Link href="/projects" className="mx-4 mb-3 block text-xs text-accent hover:underline">
        Create a project to get started →
      </Link>
    );
  }

  return (
    <div className="mx-4 mb-3">
      <label htmlFor="project-picker" className="mb-1 block text-xs font-medium text-muted">
        Project
      </label>
      <select
        id="project-picker"
        value={selected ?? ""}
        onChange={(e) => setSelectedProject(e.target.value)}
        className="w-full rounded-md border border-line-strong bg-panel px-2 py-1 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
}

// Logged-in user's name and a Log out button.
function UserBox() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    getMe()
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

  async function handleLogout() {
    await logout().catch(() => undefined);
    setSelectedProject(null);
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="border-t border-line px-4 py-3">
      {user && (
        <div className="mb-1.5 min-w-0">
          <p className="truncate text-sm font-medium text-ink">{user.name}</p>
          <p className="truncate text-xs text-muted">{user.email}</p>
        </div>
      )}
      <button onClick={handleLogout} className="text-xs text-ink-2 hover:text-ink hover:underline">
        Log out
      </button>
    </div>
  );
}

// Shows whether the backend /health endpoint answers (checks lib/api.ts works).
function BackendStatus() {
  const [state, setState] = useState<"checking" | "online" | "offline">("checking");

  useEffect(() => {
    getHealth()
      .then(() => setState("online"))
      .catch(() => setState("offline"));
  }, []);

  const color = { checking: "bg-muted", online: "bg-ok", offline: "bg-danger" }[state];

  return (
    <div className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-xs text-muted">
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} />
      Backend {state}
    </div>
  );
}

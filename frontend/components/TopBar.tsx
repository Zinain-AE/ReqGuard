"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ShieldIcon } from "@/components/AuthShell";
import { Skeleton } from "@/components/ui";
import { getHealth, getMe, listProjects, logout, type Project, type User } from "@/lib/api";
import { useUnseenAnswers } from "@/lib/newAnswers";
import { useUnseenMessages } from "@/lib/newMessages";
import { readSelected, setSelectedProject, useSelectedProject } from "@/lib/selectedProject";
import { STAGE_NAV, stageForPath, stageVars } from "@/lib/stages";

// Home, then the requirement lifecycle: collect → refine → deliver → trace.
// Each stage opens a small menu with its pages; the stage of the current page is underlined in its colour.
export default function TopBar() {
  const pathname = usePathname();
  const projectId = useSelectedProject();
  const unseen = useUnseenMessages(projectId);
  // Cleared per requirement when its answers are opened, so shown on the page itself too
  const newAnswers = useUnseenAnswers(projectId);
  const currentStage = stageForPath(pathname);
  const homeActive = pathname === "/home";

  // Same rules as before: the messages count hides on the Messages page itself
  function badgeFor(href: string) {
    const active = pathname === href || pathname.startsWith(`${href}/`);
    if (href === "/messages") return active ? 0 : unseen;
    if (href === "/clarifications") return newAnswers;
    return 0;
  }

  return (
    <header className="border-b border-line bg-canvas/85 text-ink">
      <div className="flex h-16 items-center justify-between gap-6 px-4 sm:px-10">
        <Link href="/home" className="flex shrink-0 items-center gap-2.5 text-[17px] font-semibold text-ink">
          <ShieldIcon size={20} />
          ReqGuard
        </Link>

        <nav aria-label="Main" className="flex items-center gap-4 text-[15px] sm:gap-8">
          <Link
            href="/home"
            aria-current={homeActive ? "page" : undefined}
            className={`${navItemClass(homeActive)} border-transparent!`}
          >
            Home
          </Link>
          {STAGE_NAV.map((group) => (
            <StageMenu
              key={group.stage}
              group={group}
              pathname={pathname}
              active={currentStage === group.stage}
              badgeFor={badgeFor}
            />
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 text-sm text-muted">
          <span className="hidden sm:inline">Project:</span>
          <ProjectPicker />
          <span aria-hidden="true">·</span>
          <UserMenu />
          <BackendStatus />
        </div>
      </div>
    </header>
  );
}

// Underline in the stage colour (border-stage) when active; a transparent one otherwise, so nothing shifts.
// Home has no underline in the mockups, only the brighter text.
function navItemClass(active: boolean) {
  return `flex items-center gap-1.5 border-b-2 pt-1.5 pb-1 whitespace-nowrap transition-colors ${
    active ? "border-stage font-medium text-ink" : "border-transparent text-muted hover:text-ink"
  }`;
}

const countClass = "font-mono text-xs font-semibold text-stage tabular-nums";

// Closes a popover on a click outside it or on Esc (focus goes back to its button)
function useDismiss(
  open: boolean,
  close: () => void,
  ref: React.RefObject<HTMLElement | null>,
  button: React.RefObject<HTMLButtonElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        close();
        button.current?.focus();
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref, button]);
}

// A stage in the bar: a button that shows or hides the list of its pages (disclosure navigation)
function StageMenu({
  group,
  pathname,
  active,
  badgeFor,
}: {
  group: (typeof STAGE_NAV)[number];
  pathname: string;
  active: boolean;
  badgeFor: (href: string) => number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, ref, button);

  const total = group.links.reduce((n, link) => n + badgeFor(link.href), 0);

  return (
    <div ref={ref} className="relative" style={stageVars(group.stage)}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className={navItemClass(active)}
      >
        {group.label}
        {total > 0 && (
          <span className={countClass} title="New since you last looked">
            {total > 99 ? "99+" : total}
            <span className="sr-only"> new</span>
          </span>
        )}
      </button>
      {open && (
        <ul
          id={menuId}
          className="glass absolute top-full left-1/2 z-30 mt-3 w-52 -translate-x-1/2 p-1.5 text-sm"
        >
          {group.links.map((link) => {
            const current = pathname === link.href || pathname.startsWith(`${link.href}/`);
            const badge = badgeFor(link.href);
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  onClick={close}
                  aria-current={current ? "page" : undefined}
                  className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 transition-colors ${
                    current ? "bg-stage-tint font-medium text-ink" : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
                  }`}
                >
                  {link.label}
                  {badge > 0 && (
                    <span className={countClass}>
                      {badge > 99 ? "99+" : badge}
                      <span className="sr-only">
                        {" "}
                        {link.href === "/messages" ? "new messages" : "new client answers"}
                      </span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Loads the project list and keeps the selection valid: drops deleted/foreign projects, picks the first if none
function loadProjects(setProjects: (list: Project[]) => void) {
  listProjects()
    .then((list) => {
      setProjects(list);
      const current = readSelected();
      if (!list.some((p) => String(p.id) === current)) setSelectedProject(list[0]?.id ?? null);
    })
    .catch(() => setProjects([]));
}

// Chooses the project that Sources, Messages and the other pages work on.
// Reloads the list on every navigation, and when the selection is a project it does not know yet.
function ProjectPicker() {
  const pathname = usePathname();
  const selected = useSelectedProject();
  const [projects, setProjects] = useState<Project[] | null>(null);
  // Selected somewhere else (e.g. a project just created on Home) but not in the list yet
  const missing = projects !== null && selected !== null && !projects.some((p) => String(p.id) === selected);

  useEffect(() => loadProjects(setProjects), [pathname]);
  useEffect(() => {
    if (missing) loadProjects(setProjects);
  }, [missing]);

  if (projects === null) return <Skeleton width={72} height={16} />;

  if (projects.length === 0) {
    return (
      <Link href="/projects" className="text-accent hover:underline">
        Create a project →
      </Link>
    );
  }

  return (
    <>
      <label htmlFor="project-picker" className="sr-only">
        Project
      </label>
      <select
        id="project-picker"
        value={selected ?? ""}
        onChange={(e) => setSelectedProject(e.target.value)}
        className="max-w-40 cursor-pointer appearance-none truncate rounded-sm bg-transparent text-sm text-muted outline-none hover:text-ink focus-visible:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id} className="bg-panel-solid text-ink">
            {p.name}
          </option>
        ))}
      </select>
    </>
  );
}

// Logged-in user's name; opens a small menu with the email and Log out.
function UserMenu() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, ref, button);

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
    <div ref={ref} className="relative">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        className="max-w-32 truncate rounded-sm text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {user?.name || "Account"}
      </button>
      {open && (
        <div className="glass absolute right-0 z-30 mt-3 w-60 overflow-hidden p-1.5">
          {user && (
            <div className="min-w-0 border-b border-line px-3 pt-1.5 pb-2.5">
              <p className="truncate text-sm font-medium text-ink">{user.name}</p>
              <p className="truncate font-mono text-xs text-muted">{user.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="mt-1 block w-full rounded-md px-3 py-2 text-left text-sm text-ink-2 transition-colors hover:bg-white/[0.08] hover:text-ink"
          >
            Log out
          </button>
        </div>
      )}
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
    <span className="ml-1.5 flex items-center" title={`Backend ${state}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${color}`} />
      <span className="sr-only">Backend {state}</span>
    </span>
  );
}

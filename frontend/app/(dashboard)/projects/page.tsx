"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LifecycleCounts } from "@/components/LifecycleStrip";
import {
  EmptyState,
  ErrorBanner,
  Label,
  PageHeader,
  cardClass,
  errorText,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/ui";
import {
  createProject,
  getProjectSummary,
  listProjects,
  type Project,
  type ProjectInput,
  type ProjectSummary,
} from "@/lib/api";
import { timeAgo } from "@/lib/time";

const EMPTY: ProjectInput = { name: "", description: "", scope_text: "" };

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<ProjectInput>(EMPTY);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch((err) => setError(errorText(err)));
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError("Project name is required.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const project = await createProject({ ...form, name: form.name.trim() });
      setProjects((list) => [project, ...(list ?? [])]);
      setForm(EMPTY);
      setShowForm(false);
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  const newProjectButton = (
    <button onClick={() => setShowForm(true)} className={primaryButton}>
      New project
    </button>
  );

  return (
    <div>
      <PageHeader
        crumbs={["ReqGuard", "Projects"]}
        title="Projects"
        description="Your projects and their team members."
        actions={!showForm && newProjectButton}
      />

      {showForm && (
        <form onSubmit={handleCreate} className={`${cardClass} mb-6 max-w-2xl space-y-4 p-5`}>
          <h2 className="text-base font-semibold">New project</h2>
          <div>
            <Label htmlFor="name">Name</Label>
            <input
              id="name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Acme customer portal"
              maxLength={200}
              className={inputClass}
              autoFocus
            />
          </div>
          <div>
            <Label htmlFor="description">Description</Label>
            <textarea
              id="description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={2}
              placeholder="Short summary of the project"
              className={inputClass}
            />
          </div>
          <div>
            <Label htmlFor="scope">Scope</Label>
            <textarea
              id="scope"
              value={form.scope_text}
              onChange={(e) => setForm({ ...form, scope_text: e.target.value })}
              rows={4}
              placeholder="What the client agreed to build. Used later to flag possible out-of-scope requests."
              className={inputClass}
            />
          </div>
          <ErrorBanner message={formError} />
          <div className="flex gap-3">
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving ? "Creating..." : "Create project"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setFormError("");
              }}
              className={secondaryButton}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div>
        <ErrorBanner message={error} />
        {projects === null && !error && <p className="text-sm text-muted">Loading projects...</p>}
        {projects?.length === 0 && (
          <EmptyState action={!showForm && newProjectButton}>No projects yet. Create your first one.</EmptyState>
        )}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
          {projects?.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ProjectCard({ project: p }: { project: Project }) {
  const [summary, setSummary] = useState<ProjectSummary | null>(null);
  // Read once per render pass, not during render (keeps "x min ago" pure)
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    getProjectSummary(p.id)
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setNow(Date.now()));
  }, [p.id]);

  return (
    <Link
      href={`/projects/${p.id}`}
      className={`${cardClass} group flex flex-col transition hover:border-line-strong`}
    >
      <div className="flex-1 px-4 pt-3.5 pb-3">
        <h3 className="font-semibold text-ink group-hover:text-accent">{p.name}</h3>
        <p className="mt-1 line-clamp-2 text-sm text-ink-2">{p.description || "No description"}</p>
      </div>
      <LifecycleCounts
        summary={summary}
        linked={false}
        label={`Lifecycle of ${p.name}`}
        className="border-t border-line px-3 py-2"
      />
      <div className="flex flex-wrap justify-between gap-x-3 border-t border-line bg-subtle/50 px-4 py-2 font-mono text-[11px] text-muted">
        <span>Created {new Date(p.created_at).toLocaleDateString()}</span>
        {summary && now !== null && <span>Last activity {timeAgo(summary.last_activity, now)}</span>}
      </div>
    </Link>
  );
}

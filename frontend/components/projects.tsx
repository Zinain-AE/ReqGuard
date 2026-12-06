"use client";

// Project card and the create-project form, shared by the Projects and Home pages.

import Link from "next/link";
import { useEffect, useState } from "react";
import { LifecycleCounts } from "@/components/LifecycleStrip";
import { ErrorBanner, Label, SectionTitle, errorText, ghostButton, inputClass, primaryButton } from "@/components/ui";
import { createProject, getProjectSummary, type Project, type ProjectInput, type ProjectSummary } from "@/lib/api";
import { timeAgo } from "@/lib/time";

const EMPTY: ProjectInput = { name: "", description: "", scope_text: "" };

export function NewProjectForm({ onCreated, onCancel }: { onCreated: (p: Project) => void; onCancel: () => void }) {
  const [form, setForm] = useState<ProjectInput>(EMPTY);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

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
      setForm(EMPTY);
      onCreated(project);
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleCreate} className="glass slide-in mb-6 max-w-2xl space-y-4 px-7 py-6">
      <SectionTitle>New project</SectionTitle>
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
            setFormError("");
            onCancel();
          }}
          className={ghostButton}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

// A project with its lifecycle counts and last activity; opens the project page
export function ProjectCard({ project: p, onOpen }: { project: Project; onOpen?: () => void }) {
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
      onClick={onOpen}
      className="glass group flex flex-col transition-colors hover:border-[rgba(220,224,232,.35)]! hover:bg-[rgba(150,156,168,.2)]!"
    >
      <div className="flex-1 px-5 pt-[18px] pb-3">
        <h3 className="text-lg font-semibold text-ink transition-colors group-hover:text-accent">{p.name}</h3>
        <p className="mt-1 line-clamp-2 text-sm text-muted">{p.description || "No description"}</p>
      </div>
      <LifecycleCounts
        summary={summary}
        linked={false}
        label={`Lifecycle of ${p.name}`}
        className="border-t border-line px-4 py-2.5"
      />
      <div className="flex flex-wrap justify-between gap-x-3 border-t border-line px-5 py-2.5 text-[13px] text-muted">
        <span>Created {new Date(p.created_at).toLocaleDateString()}</span>
        {summary && now !== null && <span>Last activity {timeAgo(summary.last_activity, now)}</span>}
      </div>
    </Link>
  );
}

export const projectGridClass = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-3.5";

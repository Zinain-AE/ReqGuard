"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import TagInput from "@/components/TagInput";
import {
  ErrorBanner,
  Label,
  PageHeader,
  SectionTitle,
  Skeleton,
  errorText,
  ghostButton,
  inputClass,
  primaryButton,
} from "@/components/ui";

const TH = "px-4 py-2.5 font-normal";
const TD = "px-4 py-3.5 align-top";
import {
  ROLES,
  addMember,
  deleteMember,
  getProject,
  listTeam,
  updateMember,
  type Project,
  type TeamMember,
  type TeamMemberInput,
} from "@/lib/api";

const EMPTY: TeamMemberInput = { name: "", email: "", skills: [], role: "developer" };

export default function TeamPage() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState<TeamMemberInput>(EMPTY);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([getProject(id), listTeam(id)])
      .then(([p, team]) => {
        setProject(p);
        setMembers(team);
      })
      .catch((err) => setLoadError(errorText(err)));
  }, [id]);

  function resetForm() {
    setForm(EMPTY);
    setEditingId(null);
    setFormError("");
  }

  function startEdit(m: TeamMember) {
    setForm({ name: m.name, email: m.email, skills: m.skills, role: m.role });
    setEditingId(m.id);
    setFormError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim()) {
      setFormError("Name and email are required.");
      return;
    }
    setSaving(true);
    setFormError("");
    const data = { ...form, name: form.name.trim(), email: form.email.trim() };
    try {
      if (editingId === null) {
        const member = await addMember(id, data);
        setMembers((list) => [...list, member]);
      } else {
        const member = await updateMember(id, editingId, data);
        setMembers((list) => list.map((m) => (m.id === member.id ? member : m)));
      }
      resetForm();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(m: TeamMember) {
    if (!confirm(`Remove ${m.name} from the team?`)) return;
    try {
      await deleteMember(id, m.id);
      setMembers((list) => list.filter((x) => x.id !== m.id));
      if (editingId === m.id) resetForm();
    } catch (err) {
      setFormError(errorText(err));
    }
  }

  if (loadError) {
    return (
      <div className="max-w-3xl space-y-4">
        <ErrorBanner message={loadError} />
        <Link href="/projects" className="text-sm font-medium text-accent hover:underline">
          ← Back to projects
        </Link>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="max-w-5xl space-y-6">
        <Skeleton height={36} width={200} />
        <Skeleton height={230} className="rounded-[14px]!" />
        <Skeleton height={160} className="rounded-[14px]!" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        crumbs={["Projects", project.name, "Team"]}
        title="Team"
        description="People working on this project. Skills are used later to suggest who should get each task."
        actions={
          <Link href={`/projects/${id}`} className={ghostButton}>
            ← {project.name}
          </Link>
        }
      />
      <div className="max-w-5xl">
        <form onSubmit={handleSubmit} className="glass space-y-4 px-7 py-6">
          <SectionTitle>{editingId === null ? "Add member" : "Edit member"}</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_10rem]">
            <div>
              <Label htmlFor="member-name">Name</Label>
              <input
                id="member-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={100}
                className={inputClass}
              />
            </div>
            <div>
              <Label htmlFor="member-email">Email</Label>
              <input
                id="member-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <Label htmlFor="member-role">Role</Label>
              <select
                id="member-role"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as TeamMember["role"] })}
                className={inputClass}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r === "qa" ? "QA" : r[0].toUpperCase() + r.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Label htmlFor="member-skills">Skills</Label>
            <TagInput
              id="member-skills"
              value={form.skills}
              onChange={(skills) => setForm({ ...form, skills })}
              placeholder="Type a skill and press Enter (e.g. React, Python, SQL)"
            />
          </div>
          <ErrorBanner message={formError} />
          <div className="flex gap-3">
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving ? "Saving..." : editingId === null ? "Add member" : "Save changes"}
            </button>
            {editingId !== null && (
              <button type="button" onClick={resetForm} className={ghostButton}>
                Cancel
              </button>
            )}
          </div>
        </form>

        <section aria-label="Team members" className="mt-[22px] space-y-3.5">
          <SectionTitle note={`(${members.length})`}>Members</SectionTitle>
        {/* No backdrop blur: the list can be long */}
        <div className="glass-flat overflow-x-auto p-2.5">
          <table className="w-full min-w-[40rem] border-collapse text-left">
            <thead className="text-[13px] text-muted">
              <tr>
                <th className={TH}>Name</th>
                <th className={TH}>Email</th>
                <th className={TH}>Role</th>
                <th className={TH}>Skills</th>
                <th className={TH}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {members.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-sm text-ink-2">
                    No team members yet.
                  </td>
                </tr>
              )}
              {members.map((m) => (
                <tr
                  key={m.id}
                  className={`text-sm transition-colors ${editingId === m.id ? "bg-accent-soft" : "hover:bg-white/[0.08]"}`}
                >
                  <td className={`${TD} rounded-l-[10px] text-[15px] font-medium text-ink`}>{m.name}</td>
                  <td className={`${TD} text-ink-2`}>{m.email}</td>
                  <td className={`${TD} text-ink-2`}>{m.role === "qa" ? "QA" : m.role[0].toUpperCase() + m.role.slice(1)}</td>
                  <td className={TD}>
                    <div className="flex flex-wrap gap-1.5">
                      {m.skills.length === 0 && <span className="text-muted">—</span>}
                      {m.skills.map((s) => (
                        <span key={s} className="rounded-md border border-line bg-white/[0.05] px-2 py-0.5 text-[13px] text-ink-2">
                          {s}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className={`${TD} rounded-r-[10px] text-right whitespace-nowrap`}>
                    <button onClick={() => startEdit(m)} className="text-sm font-medium text-accent hover:underline">
                      Edit
                    </button>
                    <button
                      onClick={() => handleDelete(m)}
                      className="ml-3 text-sm font-medium text-danger hover:underline"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </section>
      </div>
    </>
  );
}

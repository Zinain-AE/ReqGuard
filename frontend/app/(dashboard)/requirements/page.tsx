"use client";

import NoProjectSelected from "@/components/NoProjectSelected";
import RequirementsView from "@/components/requirements/RequirementsView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

// The view draws its own header: Validate and Extract requirements act on its list
export default function RequirementsPage() {
  const projectId = useSelectedProject();
  return projectId ? (
    <RequirementsView key={projectId} projectId={projectId} />
  ) : (
    <>
      <PageHeader
        crumbs={["Project", "Refine", "Requirements"]}
        title="Requirements"
        description="Requirements from client messages. Review, clarify and approve."
      />
      <NoProjectSelected />
    </>
  );
}

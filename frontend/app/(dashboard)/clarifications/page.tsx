"use client";

import ClarificationsView, { ClarificationsHeader } from "@/components/ClarificationsView";
import NoProjectSelected from "@/components/NoProjectSelected";
import { useSelectedProject } from "@/lib/selectedProject";

export default function ClarificationsPage() {
  const projectId = useSelectedProject();
  // ClarificationsView draws the header with its actions
  return projectId ? (
    <ClarificationsView key={projectId} projectId={projectId} />
  ) : (
    <>
      <ClarificationsHeader />
      <NoProjectSelected />
    </>
  );
}

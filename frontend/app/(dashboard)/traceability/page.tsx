"use client";

import NoProjectSelected from "@/components/NoProjectSelected";
import TraceabilityView from "@/components/trace/TraceabilityView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

// The view draws its own header: Export CSV and Find links again act on its matrix
export default function TraceabilityPage() {
  const projectId = useSelectedProject();
  return projectId ? (
    <TraceabilityView key={projectId} projectId={projectId} />
  ) : (
    <>
      <PageHeader
        crumbs={["Project", "Trace", "Traceability"]}
        title="Traceability"
        description="Each approved requirement linked to its code and tests on GitHub."
      />
      <NoProjectSelected />
    </>
  );
}

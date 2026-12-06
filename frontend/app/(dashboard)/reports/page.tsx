"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import NoProjectSelected from "@/components/NoProjectSelected";
import ReportsView from "@/components/reports/ReportsView";
import { PageHeader } from "@/components/ui";
import { setSelectedProject, useSelectedProject } from "@/lib/selectedProject";

// The pull request comment links to /reports?project=ID&report=ID: switch to that project, then drop ?project= so
// choosing another project in the top bar later is not undone
function Reports() {
  const router = useRouter();
  const projectId = useSelectedProject();
  const params = useSearchParams();
  const linked = params.get("project");
  const wanted = linked && /^\d+$/.test(linked) ? linked : null;
  const report = params.get("report");

  useEffect(() => {
    if (wanted === null) return;
    if (wanted !== projectId) setSelectedProject(wanted);
    else router.replace(report ? `/reports?report=${encodeURIComponent(report)}` : "/reports", { scroll: false });
  }, [wanted, projectId, report, router]);

  if (wanted !== null && wanted !== projectId) return <ReportsHeader />;
  return projectId ? (
    <ReportsView key={projectId} projectId={projectId} />
  ) : (
    <>
      <ReportsHeader />
      <NoProjectSelected />
    </>
  );
}

// ReportsView draws its own header with the report's range and actions; this one is for the moments without it
function ReportsHeader() {
  return (
    <PageHeader
      crumbs={["Project", "Trace", "Reports"]}
      title="Release readiness"
      description="What is approved, linked and tested, and which possible problems still need a check."
    />
  );
}

export default function ReportsPage() {
  return (
    // useSearchParams (?project=, ?report=) needs a Suspense boundary for the production build
    <Suspense fallback={<ReportsHeader />}>
      <Reports />
    </Suspense>
  );
}

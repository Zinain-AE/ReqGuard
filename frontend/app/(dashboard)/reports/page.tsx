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

  if (wanted !== null && wanted !== projectId) return <p className="text-sm text-ink-2">Loading…</p>;
  return projectId ? <ReportsView key={projectId} projectId={projectId} /> : <NoProjectSelected />;
}

export default function ReportsPage() {
  return (
    <>
      <PageHeader
        crumbs={["Project", "Trace", "Reports"]}
        title="Reports"
        description="Release readiness: what is approved, linked and tested, and which possible problems still need a check."
      />
      {/* useSearchParams (?project=, ?report=) needs a Suspense boundary for the production build */}
      <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
        <Reports />
      </Suspense>
    </>
  );
}

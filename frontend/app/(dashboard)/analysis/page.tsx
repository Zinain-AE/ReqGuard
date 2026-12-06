"use client";

import { Suspense } from "react";
import NoProjectSelected from "@/components/NoProjectSelected";
import AnalysisView, { AnalysisHeader } from "@/components/analysis/AnalysisView";
import { useSelectedProject } from "@/lib/selectedProject";

export default function AnalysisPage() {
  const projectId = useSelectedProject();
  // AnalysisView draws the header with Run detection
  return projectId ? (
    // useSearchParams (the ?finding= highlight) needs a Suspense boundary for the production build
    <Suspense fallback={<AnalysisHeader />}>
      <AnalysisView key={projectId} projectId={projectId} />
    </Suspense>
  ) : (
    <>
      <AnalysisHeader />
      <NoProjectSelected />
    </>
  );
}

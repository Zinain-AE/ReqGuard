"use client";

import { Suspense } from "react";
import NoProjectSelected from "@/components/NoProjectSelected";
import TestCasesView, { TestCasesHeader } from "@/components/testcases/TestCasesView";
import { useSelectedProject } from "@/lib/selectedProject";

export default function TestCasesPage() {
  const projectId = useSelectedProject();
  // TestCasesView draws the header with the exports and Generate
  return projectId ? (
    // useSearchParams (the ?requirement= filter) needs a Suspense boundary for the production build
    <Suspense fallback={<TestCasesHeader />}>
      <TestCasesView key={projectId} projectId={projectId} />
    </Suspense>
  ) : (
    <>
      <TestCasesHeader />
      <NoProjectSelected />
    </>
  );
}

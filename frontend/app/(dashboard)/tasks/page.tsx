"use client";

import NoProjectSelected from "@/components/NoProjectSelected";
import TasksView from "@/components/tasks/TasksView";
import { PageHeader } from "@/components/ui";
import { useSelectedProject } from "@/lib/selectedProject";

// The view draws its own header: Export CSV, Push to Jira and Group and generate act on its board
export default function TasksPage() {
  const projectId = useSelectedProject();
  return projectId ? (
    <TasksView key={projectId} projectId={projectId} />
  ) : (
    <>
      <PageHeader
        crumbs={["Project", "Deliver", "Tasks"]}
        title="Tasks"
        description="Approved requirements grouped by module, with a suggested person for each."
      />
      <NoProjectSelected />
    </>
  );
}

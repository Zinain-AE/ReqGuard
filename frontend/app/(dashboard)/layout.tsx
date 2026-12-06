// Layout for every page that shows the top bar.
// "(dashboard)" is a route group: it is not part of the URL, so pages stay at /projects, /sources, ...
// /login lives outside this group and so has no top bar.
// The liquid background (root layout) shows through: no page background here.

import StageFrame from "@/components/StageFrame";
import TopBar from "@/components/TopBar";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <StageFrame className="flex min-h-screen flex-col text-ink">
      <div className="sticky top-0 z-20">
        <TopBar />
      </div>
      <main className="flex-1">
        <div className="mx-auto w-full max-w-[1400px] min-w-0 px-4 pt-9 pb-10 sm:px-6 lg:px-10">{children}</div>
      </main>
    </StageFrame>
  );
}

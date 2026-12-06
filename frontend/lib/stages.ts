// Colour per lifecycle stage: the one place that maps routes to stages and stages to colours.
// Components read the colours through CSS variables (Tailwind: text-stage, bg-stage, bg-stage-tint, bg-stage-wash),
// so a page gets its stage's colours from its route, and a nav item or strip step can set its own.
// Status colours (green / amber / red in app/globals.css) do not depend on the stage.
//
// Contrast on the #111318 page (WCAG AA needs 4.5:1): collect 10.0:1, refine 8.4:1, deliver 10.9:1,
// trace 9.8:1, neutral 8.5:1. The tints are faint backgrounds; text on them keeps ink or the stage accent.

export type Stage = "collect" | "refine" | "deliver" | "trace" | "neutral";

type StageColors = {
  accent: string; // text, active nav underline, chips
  accentHover: string; // hover on stage-coloured controls
  tint: string; // chips, active menu item
  wash: string; // page background behind content: transparent so the liquid background shows
};

export const STAGE_COLORS: Record<Stage, StageColors> = {
  collect: { accent: "#5FD0C1", accentHover: "#7FE3D6", tint: "rgb(95 208 193 / 0.14)", wash: "transparent" },
  refine: { accent: "#93ABFF", accentHover: "#B3C4FF", tint: "rgb(147 171 255 / 0.14)", wash: "transparent" },
  deliver: { accent: "#F0BE7A", accentHover: "#F6D3A1", tint: "rgb(240 190 122 / 0.14)", wash: "transparent" },
  trace: { accent: "#C3B1FF", accentHover: "#D6CAFF", tint: "rgb(195 177 255 / 0.14)", wash: "transparent" },
  // Home, projects and account pages
  neutral: { accent: "#A9AFBD", accentHover: "#C9CEDA", tint: "rgb(255 255 255 / 0.08)", wash: "transparent" },
};

// The pages of each stage, in lifecycle order: collect → refine → deliver → trace (top bar menus)
export const STAGE_NAV: { stage: Exclude<Stage, "neutral">; label: string; links: { href: string; label: string }[] }[] =
  [
    {
      stage: "collect",
      label: "Collect",
      links: [
        { href: "/sources", label: "Sources" },
        { href: "/messages", label: "Messages" },
      ],
    },
    {
      stage: "refine",
      label: "Refine",
      links: [
        { href: "/requirements", label: "Requirements" },
        { href: "/clarifications", label: "Clarifications" },
        { href: "/test-cases", label: "Test Cases" },
      ],
    },
    { stage: "deliver", label: "Deliver", links: [{ href: "/tasks", label: "Tasks" }] },
    {
      stage: "trace",
      label: "Trace",
      links: [
        { href: "/repository", label: "Repository" },
        { href: "/traceability", label: "Traceability" },
        { href: "/analysis", label: "Analysis" },
        { href: "/reports", label: "Reports" },
      ],
    },
  ];

export function stageForPath(pathname: string): Stage {
  for (const { stage, links } of STAGE_NAV) {
    if (links.some(({ href }) => pathname === href || pathname.startsWith(`${href}/`))) return stage;
  }
  return "neutral";
}

// Inline style that sets the stage variables for an element and everything inside it
export function stageVars(stage: Stage): React.CSSProperties {
  const c = STAGE_COLORS[stage];
  return {
    "--stage-accent": c.accent,
    "--stage-accent-hover": c.accentHover,
    "--stage-tint": c.tint,
    "--stage-wash": c.wash,
  } as React.CSSProperties;
}

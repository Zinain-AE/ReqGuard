// Public landing page (docs/design/Landing.html). Logged-in users never see it: proxy.ts sends them from "/" to /home.
// Server component: the animations are CSS (app/landing.module.css); only the message-to-code story waits for
// scrolling (PlayWhenVisible). The liquid background comes from the root layout.

import Link from "next/link";
import PlayWhenVisible from "@/components/landing/PlayWhenVisible";
import { COURSE, TEAM_MEMBERS } from "@/lib/site";
import s from "./landing.module.css";

const bigButton = "rounded-xl px-[26px] py-3.5 text-base no-underline transition-colors";
const primaryBig = `${bigButton} bg-accent font-semibold text-on-accent hover:bg-accent-hover hover:text-on-accent`;
const ghostBig = `${bigButton} border border-line-strong bg-white/[0.04] text-ink hover:bg-white/[0.12] hover:text-ink`;
const sectionX = "mx-auto w-full max-w-[1280px] px-6 lg:px-16";
const h2Class = "m-0 text-[32px] leading-[1.1] font-semibold tracking-[-0.01em] sm:text-[40px]";

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col text-ink">
      <header className={`${sectionX} flex h-[72px] items-center justify-between`}>
        <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold text-ink no-underline">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6B8CFF" strokeWidth="2" aria-hidden="true">
            <path className={s.draw} pathLength={1} d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
            <path className={s.draw} pathLength={1} style={{ animationDelay: ".6s" }} d="M9 12l2 2 4-4" />
          </svg>
          ReqGuard
        </Link>
        <nav className="flex gap-2.5">
          <Link href="/login" className="px-[18px] py-2.5 text-[15px] text-ink no-underline hover:text-ink">
            Log in
          </Link>
          <Link
            href="/register"
            className="rounded-xl bg-accent px-[18px] py-2.5 text-[15px] font-semibold text-on-accent no-underline transition-colors hover:bg-accent-hover hover:text-on-accent"
          >
            Create account
          </Link>
        </nav>
      </header>

      <main className="flex-1">
        <Hero />
        <ZigzagPath />
        <MessageStory />
        <HowItWorks />
        <Tools />
        <CallToAction />
      </main>

      <footer className="border-t border-line">
        <div className={`${sectionX} flex flex-wrap gap-x-6 gap-y-1 pt-6 pb-9 text-sm text-muted`}>
          <span>ReqGuard · {COURSE}</span>
          {TEAM_MEMBERS.length > 0 && <span>Team: {TEAM_MEMBERS.join(", ")}</span>}
        </div>
      </footer>
    </div>
  );
}

function Hero() {
  return (
    <section className={`${sectionX} flex flex-col items-center gap-5 pt-14 pb-6 text-center`}>
      <span className={`${s.seq} text-sm tracking-[0.08em] text-muted`}>REQUIREMENTS, FROM CHAT TO CODE</span>
      <h1
        className={`${s.seq} m-0 max-w-[980px] text-[40px] leading-[1.05] font-semibold tracking-[-0.01em] sm:text-[52px] lg:text-[64px]`}
        style={{ animationDelay: ".1s" }}
      >
        From client chat to traced, tested code
      </h1>
      <p
        className={`${s.seq} m-0 max-w-[680px] text-lg leading-[1.6] text-ink-2 sm:text-[19px]`}
        style={{ animationDelay: ".2s" }}
      >
        ReqGuard turns client messages and voice notes into checked requirements, test cases and tasks, then links
        each one to the code and tests in your repository.
      </p>
      <div className={`${s.seq} flex flex-wrap justify-center gap-3`} style={{ animationDelay: ".3s" }}>
        <Link href="/register" className={primaryBig}>
          Get started
        </Link>
        <Link href="/login" className={ghostBig}>
          Log in
        </Link>
      </div>
    </section>
  );
}

// ---------- Zigzag path of glass platforms ----------

type Platform = {
  label: string;
  caption: string;
  // block: centre x, half width, y of the top's side corners, height of the sides
  cx: number;
  w: number;
  mid: number;
  side: number;
  colors: { left: string; right: string; top: string; edge: string; light: string; tile: string; tileOpacity: number };
  tile: { y: number; size: number; radius: number; scale: number; stroke: number; bobDelay: string };
  icon: React.ReactNode;
  alert?: boolean; // red dot: something waits for a person
  delay: number; // index for the staggered animations
  text: { x: number; y: number; anchor: "start" | "end" };
};

const PLATFORMS: Platform[] = [
  {
    label: "Collect",
    caption: "Messages and voice notes",
    cx: 230,
    w: 95,
    mid: 246,
    side: 34,
    colors: {
      left: "#5FD0C1",
      right: "#2E9E90",
      top: "#7FE3D6",
      edge: "#7FE3D6",
      light: "#B8F2EA",
      tile: "#5FD0C1",
      tileOpacity: 0.16,
    },
    tile: { y: 170, size: 96, radius: 22, scale: 2.2, stroke: 1.6, bobDelay: "0s" },
    icon: (
      <>
        <path d="M4 5h16v11H9l-5 4z" />
        <path d="M8 10h8M8 13h5" />
      </>
    ),
    delay: 0,
    text: { x: 100, y: 60, anchor: "start" },
  },
  {
    label: "Refine",
    caption: "Checked, clarified, approved",
    cx: 800,
    w: 130,
    mid: 594,
    side: 46,
    colors: {
      left: "#93ABFF",
      right: "#6B8CFF",
      top: "#B3C4FF",
      edge: "#B3C4FF",
      light: "#DCE4FF",
      tile: "#6B8CFF",
      tileOpacity: 0.18,
    },
    tile: { y: 440, size: 120, radius: 26, scale: 2.8, stroke: 1.5, bobDelay: "-1.2s" },
    icon: (
      <>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v4h4" />
        <path d="M9 13l2 2 4-4" />
      </>
    ),
    alert: true,
    delay: 1,
    text: { x: 640, y: 330, anchor: "end" },
  },
  {
    label: "Deliver",
    caption: "Test cases and tasks",
    cx: 250,
    w: 95,
    mid: 926,
    side: 34,
    colors: {
      left: "#F0BE7A",
      right: "#D39A4A",
      top: "#F6D3A1",
      edge: "#F6D3A1",
      light: "#FBE7C9",
      tile: "#F0BE7A",
      tileOpacity: 0.16,
    },
    tile: { y: 830, size: 96, radius: 22, scale: 2.2, stroke: 1.6, bobDelay: "-2.4s" },
    icon: (
      <>
        <path d="M10 6h10M10 12h10M10 18h10" />
        <path d="M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17" />
      </>
    ),
    delay: 2,
    text: { x: 90, y: 740, anchor: "start" },
  },
  {
    label: "Trace",
    caption: "Linked to code and tests",
    cx: 880,
    w: 85,
    mid: 1120,
    side: 30,
    colors: {
      left: "#C3B1FF",
      right: "#A78BFA",
      top: "#D6CAFF",
      edge: "#D6CAFF",
      light: "#EEE9FF",
      tile: "#A78BFA",
      tileOpacity: 0.18,
    },
    tile: { y: 1030, size: 88, radius: 20, scale: 2, stroke: 1.7, bobDelay: "-3.6s" },
    icon: <path d="M9 8l-4 4 4 4M15 8l4 4-4 4M13 6l-2 12" />,
    delay: 3,
    text: { x: 1080, y: 1215, anchor: "end" },
  },
];

// The dashed arrows between platforms, each in the colour of the stage it leads to
const FLOWS = [
  { d: "M330 210 C 560 190, 760 240, 790 360", head: "M776 344 l14 18 10-21", color: "#93ABFF", begin: [0, 1.3] },
  { d: "M790 700 C 780 820, 560 850, 360 840", head: "M378 828 l-20 12 18 14", color: "#F0BE7A", begin: [0.4, 1.7] },
  { d: "M250 1000 C 280 1120, 560 1150, 790 1130", head: "M772 1116 l20 14 -18 14", color: "#C3B1FF", begin: [0.8, 2.1] },
];

function PlatformStop({ p }: { p: Platform }) {
  const { cx, w, mid, side, colors, tile } = p;
  const front = mid + w / 2; // front corner of the top
  const shadowY = front + side + 18;
  const half = tile.size / 2;
  const hitY = tile.y - half - 4;
  return (
    <g className={s.stop} style={{ "--glow": colors.edge } as React.CSSProperties}>
      <title>{`${p.label}: ${p.caption}`}</title>
      <rect x={cx - w} y={hitY} width={2 * w} height={shadowY + 5 - hitY} fill="transparent" />
      <ellipse className={s.shadow} cx={cx} cy={shadowY} rx={w * 1.1} ry={w * 0.28} fill="#07080B" opacity=".7" />
      <g className={s.lift}>
        <g className={s.prism} style={{ animationDelay: `${0.1 + p.delay * 0.2}s` }}>
          <polygon
            points={`${cx - w},${mid} ${cx},${front} ${cx},${front + side} ${cx - w},${mid + side}`}
            fill={colors.left}
            fillOpacity=".32"
            stroke={colors.edge}
            strokeWidth="2"
          />
          <polygon
            points={`${cx},${front} ${cx + w},${mid} ${cx + w},${mid + side} ${cx},${front + side}`}
            fill={colors.right}
            fillOpacity=".38"
            stroke={colors.edge}
            strokeWidth="2"
          />
          <polygon
            points={`${cx},${mid - w / 2} ${cx + w},${mid} ${cx},${front} ${cx - w},${mid}`}
            fill={colors.top}
            fillOpacity=".4"
            stroke={colors.light}
            strokeWidth="2"
          />
          <ellipse cx={cx} cy={mid} rx={Math.round(w * 0.59)} ry={Math.round(w * 0.59) / 2} fill={colors.light} opacity=".3" />
        </g>
        <g className={s.up}>
          <g className={s.seq} style={{ animationDelay: `${0.9 + p.delay * 0.2}s` }}>
            <g className={s.bob} style={{ animationDelay: tile.bobDelay }}>
              <g transform={`translate(${cx} ${tile.y})`}>
                <rect
                  x={-half}
                  y={-half}
                  width={tile.size}
                  height={tile.size}
                  rx={tile.radius}
                  fill={colors.tile}
                  fillOpacity={colors.tileOpacity}
                  stroke={colors.edge}
                  strokeWidth="2"
                />
                <g
                  transform={`translate(${-12 * tile.scale} ${-12 * tile.scale}) scale(${tile.scale})`}
                  fill="none"
                  stroke={colors.light}
                  strokeWidth={tile.stroke}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {p.icon}
                </g>
                {p.alert && <circle className={s.pulse} cx={half - 2} cy={-half + 2} r="12" fill="#FF6B5E" />}
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}

function ZigzagPath() {
  return (
    <section className={`${sectionX} ${s.stage3d} flex flex-col items-center pt-5 pb-2.5`}>
      <div className={`${s.float} w-full max-w-[1100px]`}>
        <div className={s.tilt}>
          <svg
            viewBox="0 0 1100 1240"
            className="block h-auto w-full overflow-visible"
            role="img"
            aria-label="Zigzag path of glass platforms with floating icons: a chat bubble for Collect, a checked document for Refine, a checklist for Deliver and code for Trace, joined by moving dashed arrows"
          >
            {FLOWS.map((f) => (
              <g key={f.d} fill="none" stroke={f.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path className={s.flow} d={f.d} />
                <path d={f.head} />
              </g>
            ))}
            {PLATFORMS.map((p) => (
              <PlatformStop key={p.label} p={p} />
            ))}
            <g className={s.moving}>
              {FLOWS.flatMap((f) =>
                f.begin.map((b) => (
                  <circle key={`${f.d}-${b}`} r="7" fill={f.color}>
                    <animateMotion dur="2.6s" begin={`${b}s`} repeatCount="indefinite" path={f.d} />
                  </circle>
                )),
              )}
            </g>
            {PLATFORMS.map((p) => (
              <g key={p.label} fontFamily="var(--font-inter), Inter, sans-serif" textAnchor={p.text.anchor}>
                <text x={p.text.x} y={p.text.y} fontSize="40" fontWeight="600" fill={p.colors.edge}>
                  {p.label}
                </text>
                <text x={p.text.x} y={p.text.y + 32} fontSize="19" fill="#C9CEDA">
                  {p.caption}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>
      <div className={`${s.hint} mt-[34px] text-sm text-muted`}>Scroll to see how it works ↓</div>
    </section>
  );
}

// ---------- One message, followed all the way (laptop) ----------

const CLIENT_LINE = "Page gula taratari load hote hobe, ar login e OTP lagbe.";
const TYPE_START = 0.6;
const TYPE_END = 2.5;

function Typed({ text }: { text: string }) {
  const step = (TYPE_END - TYPE_START) / text.length;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {[...text].map((ch, i) => (
          <span key={i} className={s.tw} style={{ animationDelay: `${(TYPE_START + i * step).toFixed(2)}s` }}>
            {ch}
          </span>
        ))}
      </span>
    </>
  );
}

function StepArrow({ color, textColor, delay, children }: { color: string; textColor: string; delay: number; children: string }) {
  return (
    <div className="my-2 ml-3.5 flex h-9 items-center gap-3">
      <svg className={s.seq} style={{ animationDelay: `${delay}s` }} width="12" height="36" viewBox="0 0 12 36" aria-hidden="true">
        <path className={s.flow} d="M6 0 V36" stroke={color} strokeWidth="2.5" fill="none" />
      </svg>
      <span className={`${s.seq} text-[13px]`} style={{ animationDelay: `${delay + 0.1}s`, color: textColor }}>
        {children}
      </span>
    </div>
  );
}

const REQS = [
  { id: "REQ-031", text: "The system shall ask for an OTP at login.", status: "Accepted", color: "#B3C4FF", delay: 2.9 },
  { id: "REQ-032", text: "Pages shall load quickly.", status: "Vague: “taratari”", color: "#F0BE7A", delay: 3.1 },
];

function MessageStory() {
  return (
    <section className={`${sectionX} flex flex-col items-center gap-12 pt-[70px] pb-[30px] lg:flex-row`}>
      <div className="flex flex-1 flex-col gap-4">
        <h2 className={h2Class}>One message, followed all the way</h2>
        <p className="m-0 text-[17px] leading-[1.65] text-ink-2">
          A client writes in Banglish. ReqGuard pulls out the requirements, flags the vague word, and once the team
          approves, turns it into a test case, a task and a link to the code.
        </p>
      </div>

      <PlayWhenVisible className="flex w-full max-w-[700px] shrink-0 flex-col items-center">
        <div className={`${s.seq} flex w-full flex-col items-center`} style={{ animationDelay: ".2s" }}>
          {/* Screen and bezel */}
          <div className="relative w-full max-w-[640px] rounded-t-[18px] rounded-b-[4px] border-[1.5px] border-[#4A4F58] bg-[#050608] px-2.5 pt-2.5 pb-3 shadow-[0_30px_70px_rgba(0,0,0,.5)]">
            <div
              aria-hidden="true"
              className="absolute top-[9px] left-1/2 z-[1] -ml-[55px] flex h-5 w-[110px] items-center justify-center rounded-b-[10px] bg-[#050608]"
            >
              <div className="h-1.5 w-1.5 rounded-full bg-[#1E2530]" />
            </div>
            <div className="flex flex-col rounded-[10px] border border-[rgba(220,224,232,.2)] bg-[#151821] p-4 sm:p-6">
              <div aria-hidden="true" className="-mt-2 mb-4 flex gap-2">
                <span className="h-3 w-3 rounded-full bg-[#FF5F57]" />
                <span className="h-3 w-3 rounded-full bg-[#FEBC2E]" />
                <span className="h-3 w-3 rounded-full bg-[#28C840]" />
              </div>

              <div className={`${s.seq} flex justify-between text-[13px] text-muted`} style={{ animationDelay: ".45s" }}>
                <span>
                  <span className="font-medium text-[#7FE3D6]">Telegram</span> · Nadia (client)
                </span>
                <span>just now</span>
              </div>
              <p
                className={`${s.seq} mt-2 mb-0 self-start rounded-[4px_14px_14px_14px] border border-[rgba(127,227,214,.35)] bg-[rgba(95,208,193,.12)] px-4 py-3 text-base leading-[1.4]`}
                style={{ animationDelay: ".5s" }}
              >
                <Typed text={CLIENT_LINE} />
              </p>

              <StepArrow color="#93ABFF" textColor="#B3C4FF" delay={2.6}>
                AI extracts 2 requirements
              </StepArrow>

              <div className="flex flex-col gap-2">
                {REQS.map((r) => (
                  <div
                    key={r.id}
                    className={`${s.seq} flex items-baseline gap-3.5 rounded-[10px] border border-[rgba(147,171,255,.28)] bg-[rgba(147,171,255,.1)] px-3.5 py-3`}
                    style={{ animationDelay: `${r.delay}s` }}
                  >
                    <span className="font-mono text-[13px] text-[#DCE4FF]">{r.id}</span>
                    <span className="flex-1 text-[15px]">{r.text}</span>
                    <span className="text-[13px]" style={{ color: r.color }}>
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>

              <StepArrow color="#F0BE7A" textColor="#F6D3A1" delay={3.4}>
                Approved, then tested, assigned and linked
              </StepArrow>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div
                  className={`${s.seq} rounded-[10px] border border-[rgba(220,224,232,.16)] bg-white/[0.05] px-3.5 py-3`}
                  style={{ animationDelay: "3.7s" }}
                >
                  <div className="text-xs text-[#F6D3A1]">Test case</div>
                  <div className="mt-1 text-sm">OTP asked at login</div>
                </div>
                <div
                  className={`${s.seq} rounded-[10px] border border-[rgba(220,224,232,.16)] bg-white/[0.05] px-3.5 py-3`}
                  style={{ animationDelay: "3.85s" }}
                >
                  <div className="text-xs text-[#F6D3A1]">Task</div>
                  <div className="mt-1 text-sm">T-09 · Zinain</div>
                </div>
                <div
                  className={`${s.seq} rounded-[10px] border border-[rgba(195,177,255,.35)] bg-[rgba(167,139,250,.1)] px-3.5 py-3`}
                  style={{ animationDelay: "4s" }}
                >
                  <div className="text-xs text-[#D6CAFF]">Code</div>
                  <div className="mt-1 font-mono text-[13px]">auth/otp.py</div>
                </div>
              </div>

              <div
                className={`${s.seq} mt-4 flex items-center gap-2.5 text-sm text-[#D6CAFF]`}
                style={{ animationDelay: "4.3s" }}
              >
                <span className={`${s.ring} h-2.5 w-2.5 rounded-full bg-[#A78BFA]`} />
                REQ-031 traced to code and tests
              </div>
            </div>
          </div>
          {/* Base */}
          <div
            aria-hidden="true"
            className="h-3.5 w-full max-w-[720px] rounded-t-[2px] rounded-b-[18px] border border-t-0 border-[#DDE0E6] bg-[#C5C9D1] shadow-[0_18px_30px_rgba(0,0,0,.45)]"
          >
            <div className="mx-auto h-[5px] w-[110px] rounded-b-lg bg-[#9499A3]" />
          </div>
        </div>
      </PlayWhenVisible>
    </section>
  );
}

// ---------- How it works ----------

const STEPS = [
  {
    n: "01",
    title: "Collect",
    text: "Telegram, Gmail, Slack, Discord, Jira, chat exports and Bangla or English voice notes in one place.",
    rgb: "95 208 193",
    bg: 0.13,
    border: "rgb(127 227 214 / .45)",
    num: "#7FE3D6",
    head: "#B8F2EA",
  },
  {
    n: "02",
    title: "Refine",
    text: "AI finds requirements, flags vague, duplicate and conflicting ones; the client clarifies from a link.",
    rgb: "107 140 255",
    bg: 0.14,
    border: "rgb(147 171 255 / .48)",
    num: "#B3C4FF",
    head: "#DCE4FF",
  },
  {
    n: "03",
    title: "Deliver",
    text: "Approved requirements become test cases and tasks with a suggested person, pushed to Jira.",
    rgb: "240 190 122",
    bg: 0.12,
    border: "rgb(246 211 161 / .45)",
    num: "#F6D3A1",
    head: "#FBE7C9",
  },
  {
    n: "04",
    title: "Trace",
    text: "Each requirement is linked to code and tests on GitHub, with drift alerts and a release report.",
    rgb: "167 139 250",
    bg: 0.14,
    border: "rgb(195 177 255 / .48)",
    num: "#D6CAFF",
    head: "#EEE9FF",
  },
];

function HowItWorks() {
  return (
    <section className={`${sectionX} flex flex-col gap-[22px] py-10`}>
      <h2 className={h2Class}>How it works</h2>
      <div className="grid gap-5 md:grid-cols-2">
        {STEPS.map((step, i) => (
          <div
            key={step.n}
            className={`${s.card} flex min-h-[220px] flex-col gap-2.5 rounded-[18px] border p-8 backdrop-blur-[24px] backdrop-saturate-150`}
            style={{
              animationDelay: `${0.05 + i * 0.07}s`,
              background: `rgb(${step.rgb} / ${step.bg})`,
              borderColor: step.border,
              boxShadow: `inset 0 1px 0 rgba(255,255,255,.18), 0 24px 60px rgba(0,0,0,.35), 0 0 48px rgb(${step.rgb} / .14)`,
            }}
          >
            <span className="text-[15px] font-semibold" style={{ color: step.num }}>
              {step.n}
            </span>
            <h3 className="m-0 text-[26px] font-semibold" style={{ color: step.head }}>
              {step.title}
            </h3>
            <p className="m-0 text-base leading-[1.6] text-ink-2">{step.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------- Works with your tools (simple icons, not brand logos) ----------

const TOOLS: { name: string; color: string; icon: React.ReactNode }[] = [
  {
    name: "Telegram",
    color: "#2AABEE",
    icon: (
      <>
        <path d="M4 5h16v11H9l-5 4z" />
        <path d="M8 10h8M8 13h5" />
      </>
    ),
  },
  {
    name: "Gmail",
    color: "#EA4335",
    icon: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 7l9 6 9-6" />
      </>
    ),
  },
  {
    name: "Slack",
    color: "#C04BA8",
    icon: (
      <>
        <rect x="3" y="4" width="14" height="10" rx="2" />
        <path d="M7 18h12v-8" />
        <path d="M7 8h6M7 11h4" />
      </>
    ),
  },
  {
    name: "Discord",
    color: "#6B7CFF",
    icon: (
      <>
        <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
        <rect x="3" y="13" width="4" height="7" rx="1.5" />
        <rect x="17" y="13" width="4" height="7" rx="1.5" />
      </>
    ),
  },
  {
    name: "Jira",
    color: "#2684FF",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M9 4v16M15 4v16" />
        <path d="M5 8h2M11 8h2M11 11h2M17 8h2" />
      </>
    ),
  },
  { name: "GitHub", color: "#C9CEDA", icon: <path d="M9 8l-4 4 4 4M15 8l4 4-4 4M13 6l-2 12" /> },
  {
    name: "WhatsApp",
    color: "#25D366",
    icon: (
      <>
        <rect x="7" y="3" width="10" height="18" rx="2" />
        <path d="M11 18h2" />
      </>
    ),
  },
];

function Tools() {
  return (
    <section className={`${sectionX} flex flex-col gap-[18px] py-[30px]`}>
      <h2 className="m-0 text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">Works with your tools</h2>
      <ul className="m-0 flex list-none flex-wrap gap-3.5 p-0">
        {TOOLS.map((tool) => (
          <li
            key={tool.name}
            className="flex h-[120px] w-[140px] flex-col items-center justify-center gap-2.5 rounded-2xl border border-[rgba(220,224,232,.16)] bg-white/[0.06]"
          >
            <div
              className="flex h-[52px] w-[52px] items-center justify-center rounded-[14px] border"
              style={{ background: `${tool.color}26`, borderColor: `${tool.color}66` }}
            >
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke={tool.color}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {tool.icon}
              </svg>
            </div>
            <span className="text-[15px] font-semibold text-ink">{tool.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CallToAction() {
  return (
    <section className={`${sectionX} pt-[30px] pb-[50px]`}>
      <div className="glass flex flex-wrap items-center justify-between gap-6 p-10">
        <div>
          <h2 className="m-0 text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">Start a project</h2>
          <p className="mt-2 mb-0 text-base text-ink-2">AI suggests. Your team decides.</p>
        </div>
        <Link href="/register" className={primaryBig}>
          Create account
        </Link>
      </div>
    </section>
  );
}

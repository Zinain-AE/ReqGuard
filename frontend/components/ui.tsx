// Shared styles and small building blocks for the dashboard, in the "Calm dark" look (docs/design/).
// Use the semantic colour tokens from app/globals.css (canvas, panel, line, ink, muted, accent, ok, warn, danger,
// and stage / stage-tint for the page's lifecycle stage colours from lib/stages.ts).
// Backdrop blur (.glass) only on cards and dialogs, never on long scrolling lists: lists use bg-panel (no blur).

export const inputClass =
  "w-full rounded-md border border-line-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:bg-subtle disabled:text-muted";

const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-md text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

// Solid accent blue with dark text, as in the mockups
export const primaryButton = `${buttonBase} border border-transparent bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover`;

// Ghost: thin light border on a faint fill
export const ghostButton = `${buttonBase} border border-line-strong bg-white/[0.04] px-4 py-2 font-medium text-ink hover:bg-white/[0.12]`;

export const secondaryButton = ghostButton;

export const dangerButton = `${buttonBase} border border-danger/40 bg-white/[0.04] px-4 py-2 font-medium text-danger hover:bg-danger-soft`;

// Compact versions for rows and cards
export const smallPrimaryButton = `${primaryButton} px-3! py-1.5! text-[13px]!`;
export const smallGhostButton = `${ghostButton} px-3! py-1.5! text-[13px]!`;
export const smallDangerButton = `${dangerButton} px-3! py-1.5! text-[13px]!`;

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: primaryButton,
  secondary: secondaryButton,
  danger: dangerButton,
  ghost: ghostButton,
};

export function Button({
  variant = "secondary",
  size = "md",
  type = "button",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" }) {
  const sizeClass = size === "sm" ? "px-2.5! py-1! text-xs!" : "";
  return <button type={type} className={`${BUTTON_VARIANTS[variant]} ${sizeClass} ${className}`} {...props} />;
}

// Status colours only where they carry meaning: success = approved/verified, warning = needs attention,
// danger = conflict/rejected. Everything else is neutral (or plain text).
// "stage" follows the page's lifecycle stage colour (lib/stages.ts); the others are fixed
export type BadgeTone = "neutral" | "accent" | "stage" | "success" | "warning" | "danger";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "border-line bg-subtle text-ink-2",
  accent: "border-accent/30 bg-accent-soft text-ink",
  stage: "border-stage/30 bg-stage-tint text-stage",
  success: "border-ok/25 bg-ok-soft text-ok",
  warning: "border-warn/25 bg-warn-soft text-warn",
  danger: "border-danger/25 bg-danger-soft text-danger",
};

export function badgeClass(tone: BadgeTone = "neutral") {
  return `inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${BADGE_TONES[tone]}`;
}

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return <span className={badgeClass(tone)}>{children}</span>;
}

// Translucent surface without blur: for wrappers of long lists and tables
export const cardClass = "rounded-xl border border-line bg-panel";

// Ash glass card (backdrop blur): for summary cards and panels, not for long lists
export function GlassCard({
  title,
  actions,
  as: Tag = "section",
  padding = "px-7 py-6",
  className = "",
  children,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  as?: "section" | "div" | "aside" | "article";
  padding?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Tag className={`glass ${padding} ${className}`}>
      {(title || actions) && (
        <header className="mb-3 flex items-center gap-3">
          {title && <h2 className="text-lg font-semibold text-ink">{title}</h2>}
          {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </Tag>
  );
}

export function Card({
  title,
  actions,
  className = "",
  children,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <GlassCard title={title} actions={actions} className={className} padding="p-5">
      {children}
    </GlassCard>
  );
}

// Dense table: thin dividers, small header, compact rows. No blur: tables can be long.
export const tableClass = "w-full border-collapse text-sm";
export const theadClass = "border-b border-line text-left text-xs text-muted";
export const thClass = "px-3 py-2.5 font-medium";
export const tbodyClass = "divide-y divide-line";
export const trClass = "transition-colors hover:bg-white/[0.08]";
export const tdClass = "px-3 py-2 align-top text-ink";

export function Table({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={`overflow-x-auto ${cardClass} ${className}`}>
      <table className={tableClass}>{children}</table>
    </div>
  );
}

export function THead({ children }: { children: React.ReactNode }) {
  return (
    <thead className={theadClass}>
      <tr>{children}</tr>
    </thead>
  );
}

export function TH({ className = "", children }: { className?: string; children?: React.ReactNode }) {
  return <th className={`${thClass} ${className}`}>{children}</th>;
}

export function TBody({ children }: { children: React.ReactNode }) {
  return <tbody className={tbodyClass}>{children}</tbody>;
}

export function TR({ className = "", children, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr className={`${trClass} ${className}`} {...props}>
      {children}
    </tr>
  );
}

export function TD({ className = "", children, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={`${tdClass} ${className}`} {...props}>
      {children}
    </td>
  );
}

// IDs such as REQ-017, SCRUM-7 and commit hashes: IBM Plex Mono in a soft light gray, no box
export const idTagClass = "inline-block whitespace-nowrap font-mono text-[0.9em] leading-[1.5] text-ink-2";

export function IdTag({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <span className={`${idTagClass} ${className}`}>{children}</span>;
}

// Status as coloured text ("High", "Accepted", "Not ready"), no pill
const STATUS_TEXT_TONES: Record<BadgeTone, string> = {
  neutral: "text-muted",
  accent: "text-accent",
  stage: "text-stage",
  success: "text-ok",
  warning: "text-warn",
  danger: "text-danger",
};

export function StatusText({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`whitespace-nowrap text-[13px] font-semibold ${STATUS_TEXT_TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}

// Older name: a small dot and plain text. Kept for pages not yet restyled.
const DOT_TONES: Record<BadgeTone, string> = {
  neutral: "bg-muted",
  accent: "bg-accent",
  stage: "bg-stage",
  success: "bg-ok",
  warning: "bg-warn",
  danger: "bg-danger",
};

export function StatusDot({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-2 ${className}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_TONES[tone]}`} />
      {children}
    </span>
  );
}

// A coloured dot and coloured text, as on the mockups' status cards ("Connected", "Needs reconnect").
// `live` pulses the dot (something running right now, e.g. a sync); still under reduced motion.
export function StatusLight({
  tone = "neutral",
  live = false,
  className = "",
  children,
}: {
  tone?: BadgeTone;
  live?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap ${STATUS_TEXT_TONES[tone]} ${className}`}>
      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT_TONES[tone]} ${live ? "live" : ""}`} />
      {children}
    </span>
  );
}

// Card and section title: 18px semibold, with an optional muted note after it ("(12)", "code findings in range")
export function SectionTitle({
  as: Tag = "h2",
  note,
  className = "",
  children,
}: {
  as?: "h2" | "h3";
  note?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Tag className={`flex flex-wrap items-baseline gap-x-2 text-lg font-semibold text-ink ${className}`}>
      {children}
      {note != null && <span className="text-sm font-normal text-muted">{note}</span>}
    </Tag>
  );
}

// Loading placeholder: a shimmering block (still under reduced motion)
export function Skeleton({
  width,
  height = "1rem",
  className = "",
}: {
  width?: number | string;
  height?: number | string;
  className?: string;
}) {
  return <div aria-hidden="true" className={`skeleton ${className}`} style={{ width, height }} />;
}

// A client's words, quoted as received, with the channel it came from
export function QuoteBlock({
  channel,
  meta,
  className = "",
  children,
}: {
  channel?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <figure className={`border-l-2 border-line-strong py-1 pl-3 ${className}`}>
      {(channel || meta) && (
        <figcaption className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
          {channel && <span className="font-mono text-ink-2">{channel}</span>}
          {meta}
        </figcaption>
      )}
      <blockquote className="whitespace-pre-wrap text-sm text-ink">{children}</blockquote>
    </figure>
  );
}

// Page header as in the mockups: large title, one muted line, actions on the right.
// The breadcrumb stays for screen readers only.
export function PageHeader({
  crumbs,
  title,
  description,
  actions,
}: {
  crumbs: string[];
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1">
        <nav aria-label="Breadcrumb" className="sr-only">
          {crumbs.join(" / ")}
        </nav>
        <h1 className="text-[30px] leading-tight font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1.5 text-base text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}

// Empty state: one helpful sentence and at most one action, no illustration
export function EmptyState({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line-strong bg-panel px-5 py-4">
      <p className="text-sm text-ink-2">{children}</p>
      {action}
    </div>
  );
}

export function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-ink">
      {children}
    </label>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-sm text-danger">{message}</p>
  );
}

// A warning that is not an error, e.g. "AI unavailable — used rule-based extraction."
export function NoticeBanner({ message, detail }: { message: string; detail?: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-md border border-warn/25 bg-warn-soft px-3 py-2 text-sm text-warn">
      <p>{message}</p>
      {detail && <p className="mt-1 text-xs text-warn/80">{detail}</p>}
    </div>
  );
}

export function errorText(err: unknown) {
  return err instanceof Error ? err.message : "Something went wrong.";
}

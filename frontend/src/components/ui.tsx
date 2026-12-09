// UI primitives in the shadcn/ui style (local components, Tailwind classes, no runtime library).
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { cn, formatDate } from "../lib/utils";
import { label, t } from "../lib/i18n";
import type { Confidence, DocSummary } from "../lib/api";

type Variant = "default" | "primary" | "ghost" | "danger";
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }>(
  ({ className, variant = "default", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 cursor-pointer",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]",
        variant === "default" && "border border-line bg-surface hover:bg-elevated text-fg",
        variant === "primary" && "bg-fg text-bg hover:opacity-90",
        variant === "ghost" && "text-muted hover:text-fg hover:bg-elevated",
        variant === "danger" && "border border-line text-danger hover:bg-elevated",
        className,
      )}
      {...props}
    />
  ),
);

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn("h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] text-fg placeholder:text-subtle outline-none focus:border-line-strong focus:ring-2 focus:ring-accent/15", className)} {...p} />
));

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn("w-full rounded-md border border-line bg-surface px-3 py-2 text-[13px] text-fg placeholder:text-subtle outline-none focus:border-line-strong focus:ring-2 focus:ring-accent/15", className)} {...p} />
));

export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={cn("h-8 rounded-md border border-line bg-surface px-2 text-[13px] text-fg outline-none focus:border-line-strong", className)} {...p} />
);

export function Card({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-line bg-surface", className)}>
      {title && (
        <header className="flex items-center justify-between border-b border-line px-4 h-10">
          <h2 className="text-[12px] font-medium uppercase tracking-wider text-subtle">{title}</h2>
          {action}
        </header>
      )}
      <div>{children}</div>
    </section>
  );
}

export function Badge({ children, tone = "neutral", title, className }: { children: ReactNode; tone?: "neutral" | "accent" | "ok" | "warn" | "danger" | "info"; title?: string; className?: string }) {
  return (
    <span title={title} className={cn(
      "inline-flex items-center gap-1 rounded px-1.5 h-5 text-[11px] font-medium whitespace-nowrap border",
      tone === "neutral" && "border-line text-muted",
      tone === "accent" && "border-transparent bg-accent-soft text-accent",
      tone === "ok" && "border-transparent bg-ok/10 text-ok",
      tone === "warn" && "border-transparent bg-warn/10 text-warn",
      tone === "danger" && "border-transparent bg-danger/10 text-danger",
      tone === "info" && "border-transparent bg-info/10 text-info",
      className,
    )}>{children}</span>
  );
}

const confTone: Record<Confidence, "ok" | "info" | "accent" | "warn" | "neutral"> = {
  confirmed: "ok", extracted: "info", inferred: "accent", unverified: "warn", outdated: "neutral",
};
export function ConfidenceBadge({ value }: { value: Confidence | null | undefined }) {
  if (!value) return null;
  return <Badge tone={confTone[value] ?? "neutral"} title={t().confidenceHelp[value]}>{label.confidence(value)}</Badge>;
}

const statusTone: Record<string, "ok" | "warn" | "neutral" | "accent" | "info" | "danger"> = {
  active: "ok", planned: "info", idea: "accent", on_hold: "warn", completed: "neutral",
  abandoned: "neutral", unknown: "warn", unprocessed: "warn",
};
export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  return <Badge tone={statusTone[value] ?? "neutral"}>{label.status(value)}</Badge>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 items-center rounded border border-line bg-elevated px-1.5 font-mono text-[10px] text-subtle">{children}</kbd>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin text-subtle", className)} />;
}

export function Empty({ children }: { children?: ReactNode }) {
  return <div className="px-4 py-6 text-center text-[13px] text-subtle">{children ?? t().common.empty}</div>;
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-[13px] text-danger">{message}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-[13px] text-muted mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Dense document row used by every list. */
export function DocRow({ doc, showSection, right }: { doc: DocSummary; showSection?: boolean; right?: ReactNode }) {
  return (
    <Link to={`/doc/${encodeURIComponent(doc.id)}`} className="group flex items-start gap-3 px-4 py-2.5 border-b border-line last:border-b-0 hover:bg-elevated/60 transition-colors">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-[13px] group-hover:text-accent transition-colors">{doc.title}</span>
          {doc.parse_error && <Badge tone="danger" title={doc.parse_error}>errore YAML</Badge>}
        </div>
        {doc.excerpt && <p className="truncate text-[12px] text-subtle mt-0.5">{doc.excerpt}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
        {right}
        {showSection && <span className="text-[11px] text-subtle">{doc.section}</span>}
        <span className="text-[11px] text-subtle">{label.type(doc.type)}</span>
        <StatusBadge value={doc.status} />
        {doc.confidence && doc.confidence !== "confirmed" && <ConfidenceBadge value={doc.confidence} />}
        <span className="w-20 text-right text-[11px] text-subtle tabular-nums">{formatDate(doc.updated || doc.created)}</span>
      </div>
    </Link>
  );
}

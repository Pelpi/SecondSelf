// UI primitives in the shadcn/ui style (local components, Tailwind classes, no runtime library).
import { forwardRef, useEffect, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { Archive, Loader2, Star, X } from "lucide-react";
import { cn, formatDate } from "../lib/utils";
import { label, t } from "../lib/i18n";
import { TypeIcon } from "../lib/types";
import { docUrl, type Confidence, type DocSummary } from "../lib/api";

type Variant = "default" | "primary" | "ghost" | "danger" | "danger-solid";
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "icon" }>(
  ({ className, variant = "default", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 cursor-pointer whitespace-nowrap",
        size === "sm" ? "h-7 px-2.5 text-xs" : size === "icon" ? "size-7" : "h-8 px-3 text-[13px]",
        variant === "default" && "border border-line bg-surface hover:bg-elevated text-fg",
        variant === "primary" && "bg-fg text-bg hover:opacity-90",
        variant === "ghost" && "text-muted hover:text-fg hover:bg-elevated",
        variant === "danger" && "border border-line text-danger hover:bg-danger/5",
        variant === "danger-solid" && "bg-danger text-bg hover:opacity-90",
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

export function Field({ label: l, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cn("block space-y-1", className)}><span className="text-[11px] uppercase tracking-wider text-subtle">{l}</span>{children}</label>;
}

export function Card({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-line bg-surface", className)}>
      {title && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 h-10">
          <h2 className="text-[12px] font-medium uppercase tracking-wider text-subtle truncate">{title}</h2>
          {action}
        </header>
      )}
      <div>{children}</div>
    </section>
  );
}

type Tone = "neutral" | "accent" | "ok" | "warn" | "danger" | "info";
export function Badge({ children, tone = "neutral", title, className }: { children: ReactNode; tone?: Tone; title?: string; className?: string }) {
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

const confTone: Record<Confidence, Tone> = {
  confirmed: "ok", extracted: "info", inferred: "accent", unverified: "warn", outdated: "neutral",
};
export function ConfidenceBadge({ value }: { value: Confidence | null | undefined }) {
  if (!value) return null;
  return <Badge tone={confTone[value] ?? "neutral"} title={t().confidenceHelp[value]}>{label.confidence(value)}</Badge>;
}

const statusTone: Record<string, Tone> = {
  active: "ok", planning: "info", planned: "info", idea: "accent", on_hold: "warn", completed: "neutral",
  abandoned: "neutral", unknown: "warn", unprocessed: "warn", in_review: "info", accepted: "ok", rejected: "neutral",
  archived: "neutral", draft: "neutral", current: "ok", superseded: "neutral",
};
export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  return <Badge tone={statusTone[value] ?? "neutral"}>{label.status(value)}</Badge>;
}

export function PriorityBadge({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  return <Badge tone={value === "high" ? "danger" : value === "medium" ? "warn" : "neutral"}>{label.priority(value)}</Badge>;
}

export function ProgressBar({ value, className }: { value: number | null | undefined; className?: string }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-elevated", className)} title={`${v}%`}>
      <div className="h-full rounded-full bg-ok transition-[width] duration-300" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 items-center rounded border border-line bg-elevated px-1.5 font-mono text-[10px] text-subtle">{children}</kbd>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin text-subtle", className)} />;
}

export function Loading() {
  return <div className="py-16 flex justify-center"><Spinner /></div>;
}

export function Empty({ children, icon, action }: { children?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-4 py-8 text-center text-[13px] text-subtle">
      {icon && <div className="mb-2 flex justify-center opacity-70">{icon}</div>}
      <div>{children ?? t().common.empty}</div>
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-[13px] text-danger">{message}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-[13px] text-muted mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Segmented control (view switches, tabs). */
export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; className?: string;
}) {
  return (
    <div className={cn("inline-flex rounded-md border border-line bg-surface p-0.5", className)} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} title={o.title}
          onClick={() => onChange(o.value)}
          className={cn("inline-flex items-center gap-1.5 rounded px-2.5 h-7 text-[12px] cursor-pointer transition-colors",
            value === o.value ? "bg-elevated text-fg font-medium" : "text-muted hover:text-fg")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, width = 520 }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" className="animate-in max-h-[80vh] max-w-[94vw] overflow-y-auto rounded-xl border border-line-strong bg-surface shadow-2xl"
        style={{ width }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 h-11">
          <h2 className="text-[13px] font-semibold truncate">{title}</h2>
          <button onClick={onClose} className="text-subtle hover:text-fg cursor-pointer" aria-label="Chiudi"><X className="size-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Explicit confirmation for destructive or important actions. */
export function ConfirmDialog({ open, title, message, confirmLabel, danger, onConfirm, onClose }: {
  open: boolean; title: string; message: ReactNode; confirmLabel: string; danger?: boolean;
  onConfirm: () => Promise<void> | void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setErr(null); setBusy(false); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={title} width={440}>
      <div className="space-y-4 p-4">
        <div className="text-[13px] leading-relaxed text-muted">{message}</div>
        {err && <ErrorBox message={err} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t().common.cancel}</Button>
          <Button autoFocus variant={danger ? "danger-solid" : "primary"} disabled={busy} onClick={async () => {
            setBusy(true);
            try { await onConfirm(); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
          }}>{confirmLabel}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Tag chips with inline add/remove. */
export function TagEditor({ tags, onChange, suggestions = [], disabled }: { tags: string[]; onChange: (t: string[]) => void; suggestions?: string[]; disabled?: boolean }) {
  const [value, setValue] = useState("");
  const add = (raw: string) => {
    const tag = raw.trim().replace(/^#/, "");
    if (tag && !tags.some((x) => x.toLowerCase() === tag.toLowerCase())) onChange([...tags, tag]);
    setValue("");
  };
  const listId = useId();
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-1 focus-within:border-line-strong">
      {tags.map((x) => (
        <span key={x} className="inline-flex h-5 items-center gap-0.5 rounded bg-elevated pl-1.5 pr-0.5 text-[11px] text-muted">
          #{x}
          {!disabled && <button type="button" onClick={() => onChange(tags.filter((y) => y !== x))} className="rounded p-0.5 hover:text-fg cursor-pointer" aria-label={`Rimuovi ${x}`}><X className="size-2.5" /></button>}
        </span>
      ))}
      {!disabled && (
        <>
          <input value={value} list={listId} onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(value); }
              else if (e.key === "Backspace" && !value && tags.length) onChange(tags.slice(0, -1));
            }}
            onBlur={() => value && add(value)}
            placeholder={tags.length ? "" : "aggiungi tag…"} className="h-5 min-w-20 flex-1 bg-transparent text-[12px] outline-none placeholder:text-subtle" />
          <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        </>
      )}
    </div>
  );
}

/** Dense document row used by every list. */
export function DocRow({ doc, showSection, right, dateField = "updated" }: { doc: DocSummary; showSection?: boolean; right?: ReactNode; dateField?: "updated" | "created" }) {
  return (
    <Link to={docUrl(doc.id)} className="group flex items-center gap-3 px-4 py-2.5 border-b border-line last:border-b-0 hover:bg-elevated/60 transition-colors">
      <TypeIcon type={doc.type} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-medium text-[13px] group-hover:text-accent transition-colors">{doc.title}</span>
          {!!doc.favorite && <Star className="size-3 shrink-0 fill-warn text-warn" />}
          {!!doc.archived && <Archive className="size-3 shrink-0 text-subtle" />}
          {doc.parse_error && <Badge tone="danger" title={doc.parse_error}>errore YAML</Badge>}
        </div>
        {doc.excerpt && <p className="truncate text-[12px] text-subtle mt-0.5">{doc.excerpt}</p>}
      </div>
      <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
        {right}
        {showSection && <span className="text-[11px] text-subtle">{doc.category ?? doc.section}</span>}
        <span className="text-[11px] text-subtle">{label.type(doc.type)}</span>
        <StatusBadge value={doc.inbox_status && doc.inbox_status !== "accepted" ? doc.inbox_status : doc.status} />
        {doc.confidence && doc.confidence !== "confirmed" && <ConfidenceBadge value={doc.confidence} />}
        <span className="w-20 text-right text-[11px] text-subtle tabular-nums">{formatDate(dateField === "created" ? doc.created : doc.updated || doc.created)}</span>
      </div>
    </Link>
  );
}

/** Card used by the grid views. */
export function DocCard({ doc }: { doc: DocSummary }) {
  return (
    <Link to={docUrl(doc.id)} className="group flex min-h-36 flex-col rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-elevated/40">
      <div className="flex items-start gap-2.5">
        <TypeIcon type={doc.type} />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[13px] font-medium leading-snug group-hover:text-accent">{doc.title}</div>
          <div className="mt-0.5 text-[11px] text-subtle">{label.type(doc.type)}{doc.category ? ` · ${doc.category}` : ""}</div>
        </div>
        {!!doc.favorite && <Star className="size-3.5 shrink-0 fill-warn text-warn" />}
      </div>
      <p className="mt-3 line-clamp-3 flex-1 text-[12px] leading-relaxed text-muted">{doc.excerpt || <span className="text-subtle italic">Nessun contenuto.</span>}</p>
      {doc.type === "project" && doc.tasks_total ? <ProgressBar value={doc.progress} className="mt-3" /> : null}
      <div className="mt-3 flex items-center gap-1.5 overflow-hidden">
        <StatusBadge value={doc.status} />
        {doc.confidence && doc.confidence !== "confirmed" && <ConfidenceBadge value={doc.confidence} />}
        {doc.tags.slice(0, 2).map((x) => <span key={x} className="truncate text-[11px] text-subtle">#{x}</span>)}
        <span className="ml-auto shrink-0 text-[11px] text-subtle tabular-nums">{formatDate(doc.updated || doc.created)}</span>
      </div>
    </Link>
  );
}

// UI primitives in the shadcn/ui style (local components, Tailwind classes, no runtime library).
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { Archive, Star, X } from "lucide-react";
import { AnimatePresence, animate, motion, useInView, useReducedMotion } from "motion/react";
import { cn, formatDate } from "../lib/utils";
import { label, t } from "../lib/i18n";
import { towerByKey } from "../lib/towers";
import { TypeIcon } from "../lib/types";
import { markOpening } from "../lib/transition";
import { docUrl, type Confidence, type DocSummary } from "../lib/api";

type Variant = "default" | "primary" | "ghost" | "danger" | "danger-solid";
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "icon" }>(
  ({ className, variant = "default", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap select-none",
        size === "sm" ? "h-7 px-2.5 text-xs" : size === "icon" ? "size-7" : "h-8 px-3 text-[13px]",
        variant === "default" && "border border-line bg-surface hover:border-line-strong hover:bg-elevated text-fg",
        variant === "primary" && "bg-accent text-bg shadow-[inset_0_1px_0_rgb(255_255_255/0.18)] hover:brightness-110",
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
  <input ref={ref} className={cn("h-8 w-full rounded-[6px] border border-line bg-surface px-2.5 text-[13px] text-fg placeholder:text-subtle outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/15", className)} {...p} />
));

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn("w-full rounded-[6px] border border-line bg-surface px-3 py-2 text-[13px] text-fg placeholder:text-subtle outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/15", className)} {...p} />
));

export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={cn("h-8 rounded-[6px] border border-line bg-surface px-2 text-[13px] text-fg outline-none focus:border-accent/60", className)} {...p} />
);

export function Field({ label: l, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cn("block space-y-1", className)}><span className="text-[12px] text-muted">{l}</span>{children}</label>;
}

export function Card({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-[6px] border border-line bg-surface", className)}>
      {title && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 h-12">
          <h2 className="font-display truncate text-[19px] leading-none">{title}</h2>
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
      "inline-flex items-center gap-1 rounded-full px-2 h-5 text-[11px] font-medium whitespace-nowrap border",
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
    <div className={cn("h-[3px] w-full overflow-hidden rounded-full bg-elevated", className)} title={`${v}%`} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-library)]" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 items-center rounded-[4px] border border-line bg-bg/60 px-1.5 font-mono text-[10px] text-subtle">{children}</kbd>;
}

/** Small in-progress mark for buttons and drop zones: three ink dots that pulse in turn. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span role="status" aria-label="In corso" className={cn("ink-dots inline-flex items-center gap-[3px] text-accent", className)}>
      <span /><span /><span />
    </span>
  );
}

/** Quiet loading state: a lamp-lit line instead of a spinner. */
export function Loading({ label: l = "Apro le porte del castello…" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-20" role="status" aria-live="polite">
      <div className="loading-line h-px w-40 rounded-full" />
      <span className="font-display text-[17px] italic text-subtle">{l}</span>
    </div>
  );
}

export function Empty({ children, icon, action }: { children?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-6 py-10 text-center">
      {icon && <div className="mb-3 flex justify-center text-subtle/70">{icon}</div>}
      <div className="mx-auto max-w-sm font-read text-[15px] italic leading-relaxed text-muted">{children ?? t().common.empty}</div>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <div role="alert" className="rounded-[6px] border border-danger/30 bg-danger/8 px-3 py-2 text-[13px] text-danger">{message}</div>;
}

/**
 * Page title in the library's voice: an optional line saying where you are (kicker),
 * a large serif title, and a plain subtitle.
 */
export function PageHeader({ title, subtitle, actions, kicker, hue }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; kicker?: ReactNode; hue?: string }) {
  return (
    <div className="mb-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {kicker && <div className="mb-2 flex items-center gap-2 text-[12px] text-subtle">{hue && <span className="h-3 w-[3px] rounded-full" style={{ background: hue }} />}{kicker}</div>}
          <h1 className="font-display text-[44px] leading-[1] md:text-[52px]">{title}</h1>
          {subtitle && <p className="mt-2.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="cornice mt-6" aria-hidden />
    </div>
  );
}

/** Number that counts to its value when it first appears (instantly with reduced motion). */
export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const prev = useRef(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || !inView) return;
    if (reduce) { el.textContent = value.toLocaleString("it-IT"); prev.current = value; return; }
    const c = animate(prev.current, value, {
      duration: 0.9, ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => { el.textContent = Math.round(v).toLocaleString("it-IT"); },
    });
    prev.current = value;
    return () => c.stop();
  }, [value, inView, reduce]);
  return <span ref={ref} className={cn("tnum", className)}>{reduce ? value.toLocaleString("it-IT") : "0"}</span>;
}

/** Segmented control (view switches, tabs) with a sliding indicator. */
export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("inline-flex rounded-[7px] border border-line bg-surface p-0.5", className)} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} title={o.title} aria-label={o.title}
          onClick={() => onChange(o.value)}
          className={cn("relative inline-flex items-center gap-1.5 rounded-[5px] px-2.5 h-7 text-[12px] cursor-pointer transition-colors",
            value === o.value ? "text-fg font-medium" : "text-muted hover:text-fg")}>
          {value === o.value && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-[5px] bg-elevated shadow-[inset_0_0_0_1px_var(--border)]" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
          <span className="relative inline-flex items-center gap-1.5">{o.label}</span>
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
  return (
    <AnimatePresence>
      {open && (
        <motion.div key="modal" className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-[11vh] backdrop-blur-[3px]" onMouseDown={onClose}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
          <motion.div role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}
            className="max-h-[80vh] max-w-[94vw] overflow-y-auto rounded-[8px] border border-line-strong bg-surface shadow-[0_30px_80px_-20px_rgb(0_0_0/0.5)]"
            style={{ width }} onMouseDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: 14, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.99 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 h-12">
              <h2 className="font-display truncate text-[20px] leading-none">{title}</h2>
              <button onClick={onClose} className="rounded p-1 text-subtle hover:text-fg cursor-pointer" aria-label="Chiudi"><X className="size-4" /></button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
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
    <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-[6px] border border-line bg-surface px-1.5 py-1 focus-within:border-accent/60">
      {tags.map((x) => (
        <span key={x} className="inline-flex h-5 items-center gap-0.5 rounded-full border border-line pl-2 pr-0.5 text-[11px] text-muted">
          <span className="text-accent">#</span>{x}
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

/** Tag as a small catalogue mark. */
export function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-5 items-center rounded-full border border-line px-2 text-[11px] text-muted"><span className="text-accent">#</span>{children}</span>;
}

/** Dense document row used by every list: title first, catalogue details on the right. */
export function DocRow({ doc, showSection, right, dateField = "updated", compact }: { doc: DocSummary; showSection?: boolean; right?: ReactNode; dateField?: "updated" | "created"; compact?: boolean }) {
  return (
    <Link to={docUrl(doc.id)} state={{ peek: doc }} viewTransition onClick={markOpening}
      className="group relative flex items-center gap-3 px-4 py-2.5 border-b border-line last:border-b-0 transition-colors hover:bg-elevated/50">
      <span className="absolute inset-y-2 left-0 w-[2px] rounded-full opacity-0 transition-opacity group-hover:opacity-100" style={{ background: "var(--accent)" }} />
      <TypeIcon type={doc.type} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span data-vt-title className="truncate text-[13.5px] font-medium">{doc.title}</span>
          {!!doc.favorite && <Star className="size-3 shrink-0 fill-accent text-accent" aria-label="Preferito" />}
          <TowerDot tower={doc.tower} />
          {!!doc.archived && <Archive className="size-3 shrink-0 text-subtle" aria-label="Archiviato" />}
          {doc.parse_error && <Badge tone="danger" title={doc.parse_error}>errore YAML</Badge>}
        </div>
        {compact
          ? <p className="truncate text-[11.5px] text-subtle mt-0.5">{label.type(doc.type)}, {formatDate(doc.updated || doc.created)}</p>
          : doc.excerpt && <p className="truncate text-[12px] text-subtle mt-0.5">{doc.excerpt}</p>}
      </div>
      {!compact && <div className="hidden shrink-0 items-center gap-2 sm:flex">
        {right}
        {showSection && <span className="max-w-32 truncate text-[11px] text-subtle">{doc.category ?? doc.section}</span>}
        <span className="text-[11px] text-subtle">{label.type(doc.type)}</span>
        <StatusBadge value={doc.inbox_status && doc.inbox_status !== "accepted" ? doc.inbox_status : doc.status} />
        {doc.confidence && doc.confidence !== "confirmed" && <ConfidenceBadge value={doc.confidence} />}
        <span className="w-24 text-right font-mono text-[10.5px] text-subtle tnum">{formatDate(dateField === "created" ? doc.created : doc.updated || doc.created)}</span>
      </div>}
    </Link>
  );
}

/** Small coloured dot naming the tower a document belongs to (a logical view, not a folder). */
export function TowerDot({ tower }: { tower: string | null | undefined }) {
  const t = towerByKey(tower);
  if (!t) return null;
  return <span className="size-[7px] shrink-0 rounded-full" style={{ background: t.hue }} title={t.name} aria-label={t.name} role="img" />;
}

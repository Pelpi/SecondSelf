// "Volumes": how a document appears in the library. One consistent shell (a crisp sheet with a
// spine in the colour of its room), with a layout that matches what the document is:
// projects as covers, ideas as notes, experiences on a date, knowledge as reading pages,
// decisions with their state, references with their source.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Archive, CalendarClock, Star } from "lucide-react";
import { docUrl, type DocSummary } from "../lib/api";
import { label } from "../lib/i18n";
import { roomOf, shelfMark } from "../lib/rooms";
import { markOpening } from "../lib/transition";
import { TypeIcon } from "../lib/types";
import { cn, daysUntil, formatDate } from "../lib/utils";
import { ConfidenceBadge, PriorityBadge, ProgressBar, StatusBadge, TowerDot } from "./ui";

const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const readingMinutes = (words: number) => Math.max(1, Math.round(words / 220));

function Shell({ doc, children, className, footer = true }: { doc: DocSummary; children: ReactNode; className?: string; footer?: boolean }) {
  const room = roomOf(doc.type);
  return (
    <Link to={docUrl(doc.id)} state={{ peek: doc }} viewTransition onClick={markOpening}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-[3px] border border-line bg-parchment pl-5 pr-4 pb-4 pt-3",
        "transition-[transform,box-shadow,border-color] duration-500 ease-[var(--ease-library)]",
        "hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_22px_40px_-26px_rgb(var(--shadow)/0.75)]",
        !!doc.archived && "opacity-70", className)}>
      {/* the binding, in the pigment of its collection */}
      <span className="absolute inset-y-0 left-0 w-[4px] transition-[width] duration-500 group-hover:w-[6px]" style={{ background: room.hue }} />
      <span className="lamp pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-700 group-hover:opacity-100" />
      {/* archival label: collection, type and year, read from the document itself */}
      <div className="relative mb-2.5 flex items-center gap-2 border-b border-dashed border-line pb-2 font-mono text-[9.5px] text-subtle" title={`${room.name}: collocazione ${shelfMark(doc)}`}>
        <span style={{ color: room.hue }}>{shelfMark(doc)}</span>
        <span className="truncate font-sans text-[10.5px]">{room.name}</span>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
      {footer && (
        <div className="relative mt-3 flex items-center gap-1.5 overflow-hidden text-[11px] text-subtle">
          <TypeIcon type={doc.type} size="sm" />
          <span className="shrink-0">{label.type(doc.type)}</span>
          {doc.confidence && doc.confidence !== "confirmed" && <ConfidenceBadge value={doc.confidence} />}
          {doc.tags.slice(0, 2).map((x) => <span key={x} className="truncate"><span className="text-accent">#</span>{x}</span>)}
          <span className="ml-auto shrink-0 font-mono text-[10.5px] tnum">{formatDate(doc.updated || doc.created)}</span>
        </div>
      )}
    </Link>
  );
}

function Flags({ doc }: { doc: DocSummary }) {
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1 pl-2">
      <TowerDot tower={doc.tower} />
      {!!doc.favorite && <Star className="size-3.5 fill-accent text-accent" aria-label="Preferito" />}
      {!!doc.archived && <Archive className="size-3.5 text-subtle" aria-label="Archiviato" />}
    </span>
  );
}

function Due({ doc }: { doc: DocSummary }) {
  const n = daysUntil(doc.target_date);
  if (n === null || doc.status === "completed") return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px]", n < 0 ? "text-danger" : n <= 7 ? "text-warn" : "text-subtle")}>
      <CalendarClock className="size-3" />{n < 0 ? `scaduto da ${-n} g` : n === 0 ? "scade oggi" : n <= 30 ? `tra ${n} g` : formatDate(doc.target_date)}
    </span>
  );
}

/** Projects: an editorial cover. */
function Cover({ doc }: { doc: DocSummary }) {
  return (
    <Shell doc={doc} className="min-h-[230px]">
      <div className="flex items-start">
        <div className="flex flex-wrap items-center gap-1.5"><StatusBadge value={doc.status} /><PriorityBadge value={doc.priority} /></div>
        <Flags doc={doc} />
      </div>
      <h3 data-vt-title className="font-display mt-4 text-[30px] leading-[1.02]">{doc.title}</h3>
      <p className="font-read mt-2 line-clamp-3 flex-1 text-[14px] leading-relaxed text-muted">{lead(doc.excerpt) || <span className="italic text-subtle">Ancora nessuna descrizione.</span>}</p>
      <div className="mt-4 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-subtle">
          <span className="tnum">{doc.tasks_total ? `${doc.tasks_done} di ${doc.tasks_total} attività` : "Nessuna attività"}</span>
          <Due doc={doc} />
        </div>
        <ProgressBar value={doc.progress} />
      </div>
    </Shell>
  );
}

/** Ideas, hypotheses, opinions: a compact note in the owner's hand. */
function Note({ doc }: { doc: DocSummary }) {
  return (
    <Shell doc={doc} className="bg-[color-mix(in_srgb,var(--parchment)_90%,var(--room-ideas))]">
      <div className="flex items-start">
        <h3 data-vt-title className="text-[13.5px] font-medium leading-snug">{doc.title}</h3>
        <Flags doc={doc} />
      </div>
      {doc.excerpt && <p className="font-read mt-2 line-clamp-4 text-[15px] italic leading-snug text-muted">“{doc.excerpt}”</p>}
      {doc.status && <div className="mt-2"><StatusBadge value={doc.status} /></div>}
    </Shell>
  );
}

/** Experiences and events: placed on a date. */
function Dated({ doc }: { doc: DocSummary }) {
  const d = doc.event_date || doc.created;
  const [y, m, day] = (d ?? "").split("-");
  return (
    <Shell doc={doc}>
      <div className="flex gap-4">
        <div className="w-12 shrink-0 border-r border-line pr-3 text-center">
          {d ? (
            <>
              <div className="font-display text-[30px] leading-none tnum">{Number(day) || "—"}</div>
              <div className="mt-1 text-[11px] text-subtle">{MONTHS[Number(m) - 1] ?? ""}</div>
              <div className="font-mono text-[10px] text-subtle tnum">{y}</div>
            </>
          ) : <div className="text-[11px] text-subtle">senza data</div>}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start">
            <h3 data-vt-title className="font-read text-[17px] font-semibold leading-snug">{doc.title}</h3>
            <Flags doc={doc} />
          </div>
          {!doc.event_date && d && <div className="text-[11px] text-subtle">data di registrazione</div>}
          {doc.excerpt && <p className="mt-1.5 line-clamp-3 text-[12.5px] leading-relaxed text-muted">{doc.excerpt}</p>}
        </div>
      </div>
    </Shell>
  );
}

/** Knowledge, references, skills: a page meant to be read. */
function Page({ doc }: { doc: DocSummary }) {
  const isRef = doc.type === "reference";
  return (
    <Shell doc={doc}>
      <div className="flex items-start">
        <h3 data-vt-title className="font-read text-[18px] font-semibold leading-snug">{doc.title}</h3>
        <Flags doc={doc} />
      </div>
      {isRef && (doc.source || doc.category) && (
        <div className="mt-1 truncate font-mono text-[10.5px] text-subtle" title={doc.source ?? ""}>fonte: {doc.source ?? doc.category}</div>
      )}
      <p className="font-read mt-2 line-clamp-4 flex-1 text-[14px] leading-relaxed text-muted">{doc.excerpt || <span className="italic text-subtle">Pagina vuota.</span>}</p>
      {doc.word_count > 60 && <div className="mt-2 text-[11px] text-subtle">circa {readingMinutes(doc.word_count)} min di lettura</div>}
    </Shell>
  );
}

const DECISION_TONE: Record<string, string> = { current: "var(--ok)", draft: "var(--warn)", superseded: "var(--subtle)" };

/** Decisions: the state is the first thing you read. */
function Decision({ doc }: { doc: DocSummary }) {
  const tone = DECISION_TONE[doc.status ?? ""] ?? "var(--border-strong)";
  return (
    <Shell doc={doc}>
      <div className="flex items-center gap-2">
        <span className="size-2 rounded-full" style={{ background: tone, boxShadow: `0 0 0 3px color-mix(in srgb, ${tone} 22%, transparent)` }} />
        <span className="text-[12px] font-medium" style={{ color: tone }}>{doc.status ? label.status(doc.status) : "Stato non indicato"}</span>
        <Flags doc={doc} />
      </div>
      <h3 data-vt-title className="font-read mt-2 text-[17px] font-semibold leading-snug">{doc.title}</h3>
      {doc.excerpt && <p className="mt-1.5 line-clamp-3 text-[12.5px] leading-relaxed text-muted">{doc.excerpt}</p>}
    </Shell>
  );
}

/** Identity material: facts, beliefs, preferences, people. */
function Personal({ doc }: { doc: DocSummary }) {
  return (
    <Shell doc={doc}>
      <div className="flex items-start">
        {doc.identity_aspect ? <span className="text-[11px] text-subtle">{label.aspect(doc.identity_aspect)}</span> : <span />}
        <Flags doc={doc} />
      </div>
      <h3 data-vt-title className="font-display mt-1 text-[26px] leading-[1.08]">{doc.title}</h3>
      {doc.excerpt && <p className="font-read mt-2 line-clamp-3 text-[14px] leading-relaxed text-muted">{doc.excerpt}</p>}
    </Shell>
  );
}

function Plain({ doc }: { doc: DocSummary }) {
  return (
    <Shell doc={doc}>
      <div className="flex items-start">
        <h3 data-vt-title className="text-[14px] font-medium leading-snug">{doc.title}</h3>
        <Flags doc={doc} />
      </div>
      <p className="mt-2 line-clamp-3 flex-1 text-[12.5px] leading-relaxed text-muted">{doc.excerpt || <span className="italic text-subtle">Nessun contenuto.</span>}</p>
      {(doc.status || doc.inbox_status) && <div className="mt-2"><StatusBadge value={doc.inbox_status && doc.inbox_status !== "accepted" ? doc.inbox_status : doc.status} /></div>}
    </Shell>
  );
}

// A project's excerpt runs its checklist items together (the progress bar already shows
// them), so the cover keeps only the opening sentence.
function lead(text: string | null | undefined): string {
  if (!text) return "";
  return text.split(/(?<=[.!?…])\s/)[0];
}

export function Volume({ doc }: { doc: DocSummary }) {
  switch (doc.type) {
    case "project": case "goal": return <Cover doc={doc} />;
    case "idea": case "hypothesis": case "opinion": return <Note doc={doc} />;
    case "experience": case "event": return <Dated doc={doc} />;
    case "knowledge": case "reference": case "skill": return <Page doc={doc} />;
    case "decision": return <Decision doc={doc} />;
    case "fact": case "belief": case "preference": case "person": return <Personal doc={doc} />;
    default: return <Plain doc={doc} />;
  }
}

/** A spine on a shelf (collection view): height follows the length of the document. */
export function Spine({ doc }: { doc: DocSummary }) {
  const room = roomOf(doc.type);
  const h = 196 + Math.min(80, Math.round(Math.sqrt(doc.word_count || 0) * 2.4));
  const w = 40 + Math.min(22, Math.round(Math.log2((doc.word_count || 1) + 1) * 1.6));
  return (
    <Link to={docUrl(doc.id)} state={{ peek: doc }} viewTransition onClick={markOpening}
      aria-label={`${doc.title}, ${label.type(doc.type)}`} title={doc.excerpt ? `${doc.title}\n\n${doc.excerpt}` : doc.title}
      className="group relative flex shrink-0 flex-col items-center overflow-hidden rounded-t-[3px] border border-b-0 border-line bg-parchment pb-2 pt-0 transition-transform duration-300 ease-[var(--ease-library)] hover:-translate-y-3 focus-visible:-translate-y-3"
      style={{ height: h, width: w }}>
      <span className="flex h-6 w-full shrink-0 items-center justify-center font-display text-[12px] text-[var(--parchment)]" style={{ background: room.hue }}>{room.numeral}</span>
      <span className="mt-1 h-px w-3/5 shrink-0 bg-line-strong" />
      <span data-vt-title className="font-display mt-2 min-h-0 flex-1 max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-[18px] leading-none [writing-mode:vertical-rl] rotate-180">{doc.title}</span>
      {!!doc.favorite && <Star className="mt-1 size-3 shrink-0 fill-accent text-accent" />}
      <span className="lamp pointer-events-none absolute inset-0 opacity-0 transition-opacity group-hover:opacity-100" />
    </Link>
  );
}

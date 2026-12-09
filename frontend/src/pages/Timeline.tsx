import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { api, docUrl, type DocSummary } from "../lib/api";
import { label } from "../lib/i18n";
import { roomByKey, roomOf } from "../lib/rooms";
import { markOpening } from "../lib/transition";
import { useApi, useDataChanged } from "../lib/useApi";
import { Empty, Loading, PageHeader, Segmented, StatusBadge } from "../components/ui";

type Mode = "event" | "created" | "updated";
const dateOf = (d: DocSummary, m: Mode) => (m === "event" ? d.event_date : m === "created" ? d.created : d.updated);
const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

export function Timeline() {
  const [mode, setMode] = useState<Mode>("event");
  const { data, reload } = useApi(() => api.list({ limit: 5000, sort: "event" }));
  useDataChanged(useCallback(() => { reload(); }, [reload]));
  const items = (data ?? []).filter((d) => dateOf(d, mode)).sort((a, b) => (dateOf(b, mode)! > dateOf(a, mode)! ? 1 : -1));
  const years = new Map<string, DocSummary[]>();
  for (const d of items) { const y = dateOf(d, mode)!.slice(0, 4); years.set(y, [...(years.get(y) ?? []), d]); }
  const room = roomByKey("chronicle")!;

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <PageHeader kicker="Cronologia" hue={room.hue} title={room.name}
        subtitle="La tua storia nel tempo. Le date degli eventi restano distinte da quelle in cui li hai registrati o modificati." />
      <Segmented className="mb-10" value={mode} onChange={setMode} options={[
        { value: "event", label: "Quando è accaduto" },
        { value: "created", label: "Quando l'hai annotato" },
        { value: "updated", label: "Ultima modifica" },
      ]} />
      {!data ? <Loading label="Sfoglio la cronaca" /> : items.length === 0 ? (
        <div className="rounded-[8px] border border-dashed border-line-strong py-6">
          <Empty icon={<CalendarDays className="size-6" />}>
            {mode === "event"
              ? "Nessun documento ha ancora una data dell'evento. Aggiungila dalla scheda di un'esperienza, un evento o una decisione."
              : "Nessun documento con questa data."}
          </Empty>
        </div>
      ) : [...years.entries()].map(([y, docs]) => (
        <section key={y} className="mb-14 grid gap-6 md:grid-cols-[140px_minmax(0,1fr)]">
          <div className="md:sticky md:top-16 md:self-start">
            <h2 className="font-display tnum text-[56px] leading-none text-muted">{y}</h2>
            <p className="mt-1 text-[12.5px] text-subtle">{docs.length} {docs.length === 1 ? "voce" : "voci"}</p>
          </div>
          <ol className="relative border-l border-line">
            {docs.map((d) => {
              const iso = dateOf(d, mode)!;
              const r = roomOf(d.type);
              return (
                <li key={d.path} className="relative pb-6 pl-8 last:pb-0">
                  <span className="absolute -left-[5px] top-2 size-[9px] rounded-full ring-4 ring-bg" style={{ background: r.hue }} aria-hidden />
                  <div className="flex items-baseline gap-4">
                    <span className="tnum w-14 shrink-0 font-mono text-[11.5px] text-subtle">{iso.slice(8, 10)} {MONTHS[Number(iso.slice(5, 7)) - 1]}</span>
                    <div className="min-w-0">
                      <Link to={docUrl(d.id)} state={{ peek: d }} viewTransition onClick={markOpening}
                        className="font-read text-[18px] leading-snug transition-colors hover:text-accent">
                        <span data-vt-title>{d.title}</span>
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-subtle">
                        {label.type(d.type)} <StatusBadge value={d.status} />
                      </div>
                      {d.excerpt && <p className="mt-1.5 line-clamp-2 max-w-[60ch] text-[13px] text-muted">{d.excerpt}</p>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

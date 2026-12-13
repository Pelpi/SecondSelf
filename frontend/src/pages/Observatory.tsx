// The Observatory: a place to look at the castle from above. Every structure is a star (size = documents),
// lines are relations explicitly recorded between towers; the horizon is the last twelve months.
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Telescope } from "lucide-react";
import { docUrl } from "../lib/api";
import { residents, type Observatory } from "../lib/residents";
import { useApi } from "../lib/useApi";
import { cn, formatDate } from "../lib/utils";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";
import { ResidentPortrait } from "../components/Residents";

const W = 760, H = 420, CX = W / 2, CY = 250;

function Sky({ o, focus, setFocus }: { o: Observatory; focus: string | null; setFocus: (s: string | null) => void }) {
  const navigate = useNavigate();
  const stars = useMemo(() => {
    const list = o.structures;
    const max = Math.max(1, ...list.map((s) => s.documents));
    return list.map((s, i) => {
      // Towers on the inner ring, other buildings further out: a fixed, readable layout.
      const tower = s.kind === "tower";
      const ring = list.filter((x) => (x.kind === "tower") === tower);
      const k = ring.indexOf(s);
      const a = Math.PI * (1.08 + (0.84 * (k + 0.5)) / ring.length);
      const r = (tower ? 150 : 215) * (k % 2 ? 0.8 : 1);   // alternate depth so labels never collide
      return { ...s, x: CX + Math.cos(a) * r * 1.45, y: CY + Math.sin(a) * r, size: 4 + Math.sqrt(s.documents / max) * 16, i };
    });
  }, [o.structures]);
  const at = new Map(stars.map((s) => [s.slug, s]));
  const maxLink = Math.max(1, ...o.tower_links.map((l) => l.n));
  const ev = o.evolution;
  const maxEv = Math.max(1, ...ev.map((e) => e.created + e.updated));
  const horizon = ev.map((e, i) => {
    const x = (i / Math.max(1, ev.length - 1)) * W;
    const y = H - 18 - ((e.created + e.updated) / maxEv) * 60;
    return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const bg = useMemo(() => [...Array(70).keys()].map((i) => ({ x: (i * 97.3) % W, y: (i * 53.7) % (H - 90), r: (i % 5) * 0.25 + 0.4 })), []);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Volta celeste del castello: torri, edifici e legami registrati">
      <defs>
        <radialGradient id="obs-sky" cx="50%" cy="100%" r="100%"><stop offset="0" stopColor="#2b3557" /><stop offset="1" stopColor="#0f1426" /></radialGradient>
        <radialGradient id="obs-glow"><stop offset="0" stopColor="#ffe9b8" stopOpacity="0.9" /><stop offset="1" stopColor="#ffe9b8" stopOpacity="0" /></radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#obs-sky)" />
      {bg.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#dfe6ff" opacity={0.35} />)}
      {o.tower_links.map((l) => {
        const a = at.get(l.a), b = at.get(l.b);
        if (!a || !b) return null;
        const lit = !focus || focus === a.slug || focus === b.slug;
        return <line key={`${l.a}-${l.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#cdbb8a" strokeWidth={0.6 + (l.n / maxLink) * 2.6} opacity={lit ? 0.75 : 0.12}>
          <title>{`${a.name} ↔ ${b.name}: ${l.n} collegamenti registrati`}</title></line>;
      })}
      {stars.map((s) => {
        const lit = !focus || focus === s.slug;
        return (
          <g key={s.slug} transform={`translate(${s.x},${s.y})`} opacity={lit ? 1 : 0.45} className="cursor-pointer"
            onMouseEnter={() => setFocus(s.slug)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(s.slug)} onBlur={() => setFocus(null)}
            tabIndex={0} role="link" aria-label={`${s.name}: ${s.documents} documenti`}
            onClick={() => navigate(`/castle/${s.slug}`)} onKeyDown={(e) => { if (e.key === "Enter") navigate(`/castle/${s.slug}`); }}>
            <circle r={s.size * 2.2} fill="url(#obs-glow)" opacity={0.35} />
            <circle r={s.size / 2 + 1} fill={s.kind === "tower" ? "#ffe9b8" : "#bcd0ff"} />
            {s.private && <circle r={s.size / 2 + 4} fill="none" stroke="#e7b0c8" strokeDasharray="2 3" />}
            <text y={s.size / 2 + 15} textAnchor="middle" fontSize="12" fill="#e9e3d4" className="font-display">{s.name}</text>
            <text y={s.size / 2 + 28} textAnchor="middle" fontSize="10" fill="#9aa6c8">{s.documents} doc · {s.rooms} stanze</text>
          </g>
        );
      })}
      {ev.length > 1 && (
        <>
          <path d={`${horizon} L${W},${H} L0,${H} Z`} fill="#1a2018" />
          <path d={horizon} fill="none" stroke="#6f8a5a" strokeWidth="1.5" />
          <text x={8} y={H - 4} fontSize="10" fill="#8f9a86">{ev[0].month}</text>
          <text x={W - 8} y={H - 4} fontSize="10" fill="#8f9a86" textAnchor="end">{ev.at(-1)!.month}</text>
          <text x={CX} y={H - 4} fontSize="10" fill="#8f9a86" textAnchor="middle">orizzonte: documenti creati e modificati per mese</text>
        </>
      )}
    </svg>
  );
}

export function ObservatoryPage() {
  const { data: o, error } = useApi(residents.observatory);
  const [focus, setFocus] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-7xl px-8 py-8">
      <PageHeader kicker="L'Osservatorio" title="Il castello visto dall'alto"
        subtitle="Torri ed edifici come astri, i legami registrati come costellazioni. Qui si osserva: nulla viene modificato." />
      {error && <ErrorBox message={error} />}
      {!o && !error && <Loading label="Si apre la cupola…" />}
      {o && o.structures.length === 0 && <Empty icon={<Telescope className="size-6" />}>Nessuna struttura da osservare.</Empty>}
      {o && o.structures.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-5">
            <div className="overflow-hidden rounded-[6px] border border-line"><Sky o={o} focus={focus} setFocus={setFocus} /></div>
            <p className="text-[13px] text-muted">
              {o.totals.documents} documenti in {o.totals.towers} torri{o.totals.buildings ? `, ${o.totals.buildings} altri edifici` : ""} e {o.totals.rooms} stanze.
              {" "}{o.totals.explicit_links} collegamenti registrati da te; {o.totals.suggested_links} suggeriti dall'AI e in attesa di revisione
              {o.new_relations ? `; ${o.new_relations} nuovi questa settimana` : ""}.
            </p>
            <div className="grid gap-5 md:grid-cols-2">
              <Card title="Aree più sviluppate">
                <AreaList plants={o.most_developed} />
              </Card>
              <Card title="Aree meno sviluppate">
                <AreaList plants={o.least_developed} />
              </Card>
            </div>
            <Card title="Il giardino, in sintesi">
              <div className="flex flex-wrap gap-2 px-4 py-3">
                {Object.entries(o.garden_stages).filter(([, n]) => n > 0).map(([k, n]) => <Link key={k} to="/garden"><Badge tone="neutral">{k}: {n}</Badge></Link>)}
              </div>
            </Card>
          </div>
          <aside className="space-y-5">
            <Card title="Progetti attivi">
              {o.active_projects.length === 0 ? <p className="px-4 py-3 text-[13px] text-subtle">Nessun progetto attivo.</p> : (
                <ul className="divide-y divide-line text-[13px]">
                  {o.active_projects.map((p) => <li key={p.id} className="flex items-center gap-2 px-4 py-2"><Link to={docUrl(p.id)} className="min-w-0 flex-1 truncate hover:underline">{p.title}</Link><span className="text-[11px] text-subtle">{formatDate(p.updated)}</span></li>)}
                </ul>
              )}
            </Card>
            <Card title="Gli abitanti, questa settimana">
              <ul className="divide-y divide-line text-[13px]">
                {o.residents.map((r) => {
                  const total = Object.values(r.week).reduce((a, b) => a + b, 0);
                  return (
                    <li key={r.id}>
                      <Link to={`/residents/${r.id}`} className="flex items-center gap-3 px-4 py-2 hover:bg-surface-2">
                        <ResidentPortrait id={r.id} size={30} />
                        <span className="min-w-0 flex-1"><span className="block">{r.name}</span><span className="block text-[11.5px] text-subtle">{r.title}</span></span>
                        <span className={cn("text-[12px]", total ? "text-ink" : "text-subtle")}>{total ? `${r.week.completed ?? 0} ${(r.week.completed ?? 0) === 1 ? "compito concluso" : "compiti conclusi"}` : "nessun compito"}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
            <Card title="Il modello locale">
              <div className="space-y-1 px-4 py-3 text-[13px]">
                {o.ai.chat ? <p>{o.ai.chat.model} <span className="text-subtle">({o.ai.chat.provider}{o.ai.chat.local ? ", locale" : ", esterno"})</span></p>
                  : <p className="text-subtle">Nessun modello configurato: gli abitanti lavorano solo con il codice deterministico.</p>}
                <p className="text-subtle">Coda: {Object.values(o.ai.queue.queued).reduce((a, b) => a + b, 0)} in attesa, {o.ai.queue.running.length} in corso{o.ai.queue.quiet_hours ? " · ore di silenzio" : ""}.</p>
                <Link to="/residents?tab=queue" className="text-accent hover:underline">Apri la coda</Link>
              </div>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

function AreaList({ plants }: { plants: Observatory["most_developed"] }) {
  if (!plants.length) return <p className="px-4 py-3 text-[13px] text-subtle">Nessuna area.</p>;
  return (
    <ul className="divide-y divide-line text-[13px]">
      {plants.map((p) => (
        <li key={p.id}><Link to={`/garden?p=${encodeURIComponent(p.id)}`} className="flex items-center gap-2 px-4 py-2 hover:bg-surface-2">
          <span className="min-w-0 flex-1 truncate">{p.name} <span className="text-subtle">· {p.tower_name}</span></span>
          <span className="text-[11.5px] text-subtle">{p.metrics.documents} doc</span>
        </Link></li>
      ))}
    </ul>
  );
}


// The castle without WebGL: the same castle drawn in SVG, from the same real data.
// Towers are focusable and open on click/Enter; data-tower marks them as drop targets.
import type { TowerKey } from "../lib/api";
import { TOWERS } from "../lib/towers";
import type { CastleData } from "../three/Castle3D";

// x position, base y, height, width — back towers sit higher and smaller (simple perspective).
const LAYOUT: Record<string, { x: number; y: number; h: number; w: number }> = {
  cultura: { x: 205, y: 268, h: 150, w: 46 },
  lavoro: { x: 495, y: 268, h: 138, w: 46 },
  personale: { x: 150, y: 330, h: 140, w: 58 },
  creativita: { x: 550, y: 330, h: 150, w: 58 },
};

export function CastleFallback({ data, onOpen, dropTarget }: { data: CastleData; onOpen: (k: TowerKey | "keep") => void; dropTarget: TowerKey | "keep" | null }) {
  const max = Math.max(1, ...data.buildings.map((t) => t.count));
  const count = (k: TowerKey) => data.buildings.find((t) => t.slug === k)?.count ?? 0;
  const name = (k: TowerKey) => data.buildings.find((t) => t.slug === k)?.name;
  const others = data.buildings.filter((b) => !b.is_system);
  const order: TowerKey[] = ["cultura", "lavoro", "personale", "creativita"];
  const SLOTS: [number, number][] = [[42, 380], [92, 392], [608, 392], [658, 380], [66, 424], [634, 424]];
  const key = (k: TowerKey | "keep") => (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(k); } };
  return (
    <svg viewBox="0 0 700 440" className="h-full w-full" role="group" aria-label="Il castello e le sue quattro torri">
      {/* water and island */}
      <ellipse cx={350} cy={385} rx={340} ry={48} fill="var(--c-water)" opacity={0.55} />
      <path d="M70 372 Q350 322 630 372 L600 400 Q350 425 100 400 Z" fill="var(--c-stone)" />
      <path d="M78 370 Q350 318 622 370 Q350 345 78 370 Z" fill="var(--c-sage)" />
      {/* trees */}
      {[95, 118, 590, 612, 640].map((x, i) => (
        <path key={x} d={`M${x} ${372 - (i % 2) * 6} l12 -34 l12 34 Z`} fill="var(--c-forest)" />
      ))}
      {/* back wall */}
      <rect x={205} y={252} width={290} height={44} fill="var(--c-stone)" stroke="var(--border-strong)" />
      {Array.from({ length: 14 }, (_, i) => <rect key={i} x={212 + i * 20} y={244} width={10} height={9} fill="var(--c-stone)" />)}
      {/* keep */}
      <g data-tower="keep" role="button" tabIndex={0} aria-label={`Il Grande Archivio: ${data.total} documenti`} onClick={() => onOpen("keep")} onKeyDown={key("keep")}
        className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-accent">
        <rect x={300} y={170} width={100} height={150} fill="var(--c-ivory)" stroke={dropTarget === "keep" ? "var(--accent)" : "var(--border-strong)"} strokeWidth={dropTarget === "keep" ? 3 : 1} />
        {Array.from({ length: 5 }, (_, i) => <rect key={i} x={302 + i * 20} y={160} width={11} height={11} fill="var(--c-ivory)" stroke="var(--border-strong)" />)}
        <path d="M335 320 V290 a15 15 0 0 1 30 0 V320 Z" fill="var(--c-wood)" />
        <text x={350} y={150} textAnchor="middle" className="font-display" fontSize={20} fill="var(--fg)">Il Grande Archivio</text>
        <text x={350} y={240} textAnchor="middle" fontSize={13} fill="var(--muted)">{data.total} documenti</text>
      </g>
      {/* front wall */}
      <rect x={150} y={318} width={400} height={44} fill="var(--c-stone)" stroke="var(--border-strong)" />
      {Array.from({ length: 19 }, (_, i) => <rect key={i} x={158 + i * 20} y={310} width={10} height={9} fill="var(--c-stone)" />)}
      <path d="M330 362 V336 a20 20 0 0 1 40 0 V362 Z" fill="var(--c-wood)" />
      {/* towers */}
      {order.map((k) => {
        const t = TOWERS.find((x) => x.key === k)!, L = LAYOUT[k], n = count(k);
        const top = L.y - L.h, fill = Math.max(0.04, n / max);
        const drop = dropTarget === k;
        return (
          <g key={k} data-tower={k} role="button" tabIndex={0} aria-label={`${name(k) ?? t.name}: ${n} documenti`}
            onClick={() => onOpen(k)} onKeyDown={key(k)} className="group cursor-pointer outline-none">
            <rect x={L.x - L.w / 2} y={top} width={L.w} height={L.h} fill={t.paint[0]} stroke={drop ? t.hue : "var(--border-strong)"} strokeWidth={drop ? 3 : 1}
              className="transition-[stroke-width] group-hover:[stroke-width:2.5] group-focus-visible:[stroke-width:3]" />
            <rect x={L.x - L.w / 2} y={L.y - L.h * fill} width={L.w} height={L.h * fill} fill={t.paint[2]} opacity={0.35} />
            <rect x={L.x - L.w / 2 - 5} y={top - 8} width={L.w + 10} height={10} fill={t.paint[1]} />
            <path d={`M${L.x - L.w / 2 - 8} ${top - 8} L${L.x} ${top - 58} L${L.x + L.w / 2 + 8} ${top - 8} Z`} fill="var(--c-terracotta)" />
            <path d={`M${L.x} ${top - 58} V${top - 76} l16 5 l-16 5`} fill={t.paint[2]} stroke="var(--c-wood)" strokeWidth={1} />
            <rect x={L.x - 5} y={top + 26} width={10} height={18} rx={5} fill="var(--c-gold)" opacity={n ? 0.9 : 0.25} />
            <text x={L.x} y={L.y + (L.y > 300 ? 62 : -L.h - 86)} textAnchor="middle" fontSize={13} fill={t.hue} fontWeight={600}>{t.short}</text>
            <text x={L.x} y={L.y + (L.y > 300 ? 77 : -L.h - 71)} textAnchor="middle" fontSize={11.5} fill="var(--muted)">{n} doc.</text>
          </g>
        );
      })}
      {/* buildings of the Architect's Workshop, on the shore around the castle */}
      {others.slice(0, SLOTS.length).map((b, i) => {
        const [x, y] = SLOTS[i], drop = dropTarget === b.slug;
        return (
          <g key={b.slug} data-tower={b.slug} role="button" tabIndex={0} aria-label={`${b.name}, ${b.type_label}: ${b.count} documenti`}
            onClick={() => onOpen(b.slug)} onKeyDown={key(b.slug)} className="group cursor-pointer outline-none">
            <rect x={x - 15} y={y - 22} width={30} height={22} fill={b.primary_color} stroke={drop ? b.accent_color : "var(--border-strong)"} strokeWidth={drop ? 3 : 1}
              className="group-hover:[stroke-width:2.5] group-focus-visible:[stroke-width:3]" />
            <path d={`M${x - 19} ${y - 22} L${x} ${y - 40} L${x + 19} ${y - 22} Z`} fill={b.secondary_color} />
            <rect x={x - 4} y={y - 12} width={8} height={12} fill="var(--c-wood)" />
            <title>{`${b.name}: ${b.count} documenti`}</title>
          </g>
        );
      })}
      {others.length > SLOTS.length && (
        <text x={350} y={432} textAnchor="middle" fontSize={11.5} fill="var(--muted)">e altri {others.length - SLOTS.length} edifici: elencati sotto il castello</text>
      )}
    </svg>
  );
}

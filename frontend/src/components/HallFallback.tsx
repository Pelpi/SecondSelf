// The Great Hall without WebGL: a portico in elevation, drawn in SVG from the same data.
// Each bay holds one collection's cabinet; every small scroll end is a real document
// (when a collection is larger than its cabinet, one scroll stands for several).
import type { RoomKey } from "../lib/rooms";
import type { HallData } from "../three/GreatHall";

export function HallFallback({ data, onOpen }: { data: HallData; onOpen: (k: RoomKey) => void }) {
  const bays = [...data.rooms.filter((r) => r.key !== "archive"), { key: "archive" as RoomKey, name: "Il Grande Archivio", plain: "Tutta la collezione", hue: "var(--room-archive)", count: data.archive }];
  const W = 640, H = 440, top = 120, floor = 380;
  const bay = (W - 60) / bays.length;
  const cols = 6, rows = 8, cap = cols * rows;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="group" aria-label="Le collezioni della biblioteca">
      {/* pediment, entablature, steps */}
      <path d={`M30 ${top - 12} L${W / 2} 34 L${W - 30} ${top - 12} Z`} fill="none" stroke="var(--border-strong)" strokeWidth={1.4} />
      <rect x={24} y={top - 12} width={W - 48} height={14} fill="var(--surface)" stroke="var(--border-strong)" />
      {Array.from({ length: 52 }, (_, i) => <rect key={i} x={28 + i * 11.2} y={top + 3} width={6} height={5} fill="var(--border-strong)" opacity={0.6} />)}
      <rect x={18} y={floor} width={W - 36} height={10} fill="var(--elevated)" stroke="var(--border)" />
      <rect x={8} y={floor + 10} width={W - 16} height={10} fill="var(--elevated)" stroke="var(--border)" />
      {Array.from({ length: bays.length + 1 }, (_, i) => {
        const x = 30 + i * bay;
        return (
          <g key={i}>
            <rect x={x - 9} y={top + 12} width={18} height={floor - top - 12} fill="var(--surface)" stroke="var(--border-strong)" strokeWidth={0.8} />
            {[-4, 0, 4].map((d) => <line key={d} x1={x + d} x2={x + d} y1={top + 18} y2={floor - 6} stroke="var(--border)" strokeWidth={0.7} />)}
            <rect x={x - 13} y={top + 10} width={26} height={7} fill="var(--elevated)" stroke="var(--border-strong)" strokeWidth={0.8} />
          </g>
        );
      })}
      {bays.map((r, i) => {
        const cx = 30 + i * bay + bay / 2;
        const per = Math.max(1, Math.ceil(r.count / cap));
        const shown = Math.min(cap, Math.ceil(r.count / per));
        const cw = bay - 34, x0 = cx - cw / 2, y0 = top + 70;
        return (
          <g key={r.key} role="button" tabIndex={0} aria-label={`${r.name}: ${r.count} documenti`} className="group cursor-pointer outline-none"
            onClick={() => onOpen(r.key)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(r.key)}>
            <rect x={x0 - 4} y={y0 - 8} width={cw + 8} height={rows * 17 + 14} fill="var(--walnut)" rx={1.5} className="transition-opacity group-hover:opacity-90" opacity={0.85} />
            <rect x={x0 - 4} y={y0 - 8} width={cw + 8} height={3} fill={r.hue} />
            {Array.from({ length: shown }, (_, j) => {
              const c = j % cols, row = rows - 1 - Math.floor(j / cols);
              return <circle key={j} cx={x0 + (c + 0.5) * (cw / cols)} cy={y0 + row * 17 + 6} r={Math.min(5, cw / cols / 2.6)} fill="var(--stone)" stroke={r.hue} strokeWidth={1.2} />;
            })}
            <text x={cx} y={floor + 40} textAnchor="middle" fill="var(--fg)" fontSize={14} fontFamily="var(--font-display)" className="transition-colors group-hover:fill-[var(--accent)]">{r.plain}</text>
            <text x={cx} y={floor + 54} textAnchor="middle" fill="var(--subtle)" fontSize={10.5}>{r.count}{per > 1 ? `, 1 rotolo ogni ${per}` : ""}</text>
          </g>
        );
      })}
    </svg>
  );
}

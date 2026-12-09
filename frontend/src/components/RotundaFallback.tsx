// The rotunda without WebGL: the same rooms as stacks of volumes, drawn in SVG.
import type { RoomKey } from "../lib/rooms";
import type { CoreRoom } from "../three/KnowledgeCore";

export function RotundaFallback({ rooms, onOpen }: { rooms: CoreRoom[]; onOpen: (k: RoomKey) => void }) {
  const W = 600, H = 420, base = 330;
  const max = Math.max(1, ...rooms.map((r) => r.count));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="group" aria-label="Le sale della biblioteca">
      <ellipse cx={W / 2} cy={base + 8} rx={250} ry={34} fill="none" stroke="var(--accent)" strokeOpacity={0.35} />
      {rooms.map((r, i) => {
        const x = 80 + i * ((W - 160) / Math.max(1, rooms.length - 1));
        const y = base - Math.abs(i - (rooms.length - 1) / 2) * -10;
        const slabs = Math.max(0, Math.round((r.count / max) * 22));
        return (
          <g key={r.key} role="button" tabIndex={0} aria-label={`${r.name}: ${r.count} documenti`} className="cursor-pointer outline-none [&:hover_.slab]:opacity-100 [&:focus-visible_.slab]:opacity-100"
            onClick={() => onOpen(r.key)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(r.key)}>
            <ellipse cx={x} cy={y + 4} rx={40} ry={8} fill={r.hue} opacity={0.25} />
            {Array.from({ length: slabs }, (_, j) => (
              <rect key={j} className="slab transition-opacity" x={x - 32 + ((j * 7) % 5) - 2} y={y - (j + 1) * 9} width={64} height={6.5} rx={1}
                fill={r.hue} opacity={0.55 + (j % 3) * 0.12} />
            ))}
            <text x={x} y={y + 34} textAnchor="middle" fill="var(--muted)" fontSize={13} fontFamily="var(--font-display)">{r.plain}</text>
            <text x={x} y={y + 50} textAnchor="middle" fill="var(--subtle)" fontSize={11}>{r.count}</text>
          </g>
        );
      })}
    </svg>
  );
}

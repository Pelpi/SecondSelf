/** The mark of SELF CASTLE: a keep between two towers with pointed roofs, on a low hill. */
export function CastleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      <path d="M5.5 12.5 L8 7 L10.5 12.5" />
      <path d="M21.5 12.5 L24 7 L26.5 12.5" />
      <path d="M6 12.5 V25 M10 12.5 V25 M22 12.5 V25 M26 12.5 V25" />
      <path d="M10 15 H12.5 V13 H14.5 V15 H17.5 V13 H19.5 V15 H22" />
      <path d="M13.8 25 V21.2 a2.2 2.2 0 0 1 4.4 0 V25" />
      <path d="M3 25.5 C9 24.2 23 24.2 29 25.5" />
      <path d="M8 4.2 V7 M24 4.2 V7" />
    </svg>
  );
}

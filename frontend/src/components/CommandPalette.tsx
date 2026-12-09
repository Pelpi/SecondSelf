import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, Search } from "lucide-react";
import { api, type SearchHit } from "../lib/api";
import { label, t } from "../lib/i18n";
import { cn, formatDate, splitHighlights } from "../lib/utils";
import { Kbd, Spinner, StatusBadge } from "./ui";

export function Snippet({ text }: { text: string }) {
  return <>{splitHighlights(text).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const nav = useNavigate();

  useEffect(() => {
    if (open) { setQ(""); setHits([]); setSel(0); }
  }, [open]);

  useEffect(() => {
    if (!q.trim()) { setHits([]); return; }
    setLoading(true);
    const h = setTimeout(async () => {
      try { setHits(await api.search(q, {})); setSel(0); } finally { setLoading(false); }
    }, 120);
    return () => clearTimeout(h);
  }, [q]);

  if (!open) return null;
  const go = (h?: SearchHit) => { if (h) { onClose(); nav(`/doc/${encodeURIComponent(h.id)}`); } };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="animate-in w-[640px] max-w-[92vw] overflow-hidden rounded-xl border border-line-strong bg-surface shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-subtle" />
          <input
            ref={inputRef}
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              else if (e.key === "Enter") {
                if (e.ctrlKey || e.metaKey) { onClose(); nav(`/search?q=${encodeURIComponent(q)}`); }
                else go(hits[sel]);
              }
            }}
            placeholder={t().common.searchPlaceholder}
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle"
          />
          {loading && <Spinner />}
        </div>
        <div className="max-h-[55vh] overflow-y-auto">
          {q && !loading && hits.length === 0 && <div className="px-4 py-8 text-center text-[13px] text-subtle">Nessun risultato per “{q}”.</div>}
          {hits.map((h, i) => (
            <button
              key={h.path}
              onMouseEnter={() => setSel(i)}
              onClick={() => go(h)}
              className={cn("flex w-full items-start gap-3 px-4 py-2.5 text-left cursor-pointer", i === sel && "bg-elevated")}
            >
              <FileText className="mt-0.5 size-4 shrink-0 text-subtle" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-medium">{h.title}</span>
                  <span className="text-[11px] text-subtle">{label.type(h.type)}</span>
                  <StatusBadge value={h.status} />
                </div>
                <p className="mt-0.5 line-clamp-2 text-[12px] text-muted"><Snippet text={h.snippet} /></p>
              </div>
              <span className="shrink-0 text-[11px] text-subtle">{formatDate(h.updated)}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-4 h-9 text-[11px] text-subtle">
          <span><Kbd>↑↓</Kbd> naviga</span><span><Kbd>Invio</Kbd> apri</span><span><Kbd>Ctrl Invio</Kbd> tutti i risultati</span><span><Kbd>Esc</Kbd> chiudi</span>
        </div>
      </div>
    </div>
  );
}

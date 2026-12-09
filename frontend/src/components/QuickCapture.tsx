import { useState } from "react";
import { CornerDownLeft } from "lucide-react";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { dataChanged } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Input, Textarea } from "./ui";

/** Fast capture into the Inbox. Nothing is classified automatically: the kind only drives offline suggestions. */
export function QuickCapture({ autoFocus, onCaptured }: { autoFocus?: boolean; onCaptured?: (id: string) => void }) {
  const meta = useMeta();
  const [kind, setKind] = useState("note");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const submit = async () => {
    if (!text.trim() && !url.trim()) return;
    setState("saving");
    try {
      const doc = await api.capture({ text, kind, url: url.trim() || undefined });
      setText(""); setUrl("");
      setState("saved");
      dataChanged();
      onCaptured?.(doc.id);
      setTimeout(() => setState("idle"), 1800);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("error");
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {meta.capture_kinds.map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)}
            className={cn("h-6 rounded-full border px-2.5 text-[11px] transition-colors cursor-pointer",
              kind === k ? "border-transparent bg-fg text-bg" : "border-line text-muted hover:text-fg")}>
            {t().capture[k] ?? k}
          </button>
        ))}
      </div>
      {kind === "link" && <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" aria-label="Link" />}
      <div className="relative">
        <Textarea
          autoFocus={autoFocus}
          rows={kind === "document" ? 6 : 2}
          value={text}
          placeholder={kind === "link" ? "Perché è interessante? (facoltativo)" : t().common.capturePlaceholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (kind !== "document" ? !e.shiftKey : e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
          }}
          aria-label="Testo da catturare"
          className="resize-none pb-7 bg-surface"
        />
        <div className="absolute right-3 bottom-2 flex items-center gap-1 text-[11px] text-subtle">
          {state === "saved" ? <span className="text-ok">{t().common.captured}</span>
            : state === "error" ? <span className="text-danger">{error || "Errore nel salvataggio"}</span>
            : <><CornerDownLeft className="size-3" /> {kind === "document" ? "Ctrl+Invio per salvare" : "Invio salva, Maiusc+Invio va a capo"}. Finisce nell'Inbox come “{t().capture[kind]}”.</>}
        </div>
      </div>
    </div>
  );
}

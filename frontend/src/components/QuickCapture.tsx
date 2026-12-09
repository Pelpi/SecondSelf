import { useState } from "react";
import { CornerDownLeft } from "lucide-react";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import { dataChanged } from "../lib/useApi";
import { Textarea } from "./ui";

export function QuickCapture() {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const submit = async () => {
    if (!text.trim()) return;
    setState("saving");
    try {
      await api.capture(text);
      setText("");
      setState("saved");
      dataChanged();
      setTimeout(() => setState("idle"), 1800);
    } catch {
      setState("error");
    }
  };
  return (
    <div className="relative">
      <Textarea
        rows={2}
        value={text}
        placeholder={t().common.capturePlaceholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
        }}
        className="resize-none pr-28 bg-surface"
      />
      <div className="absolute right-3 bottom-2.5 flex items-center gap-1 text-[11px] text-subtle">
        {state === "saved" ? <span className="text-ok">{t().common.captured}</span>
          : state === "error" ? <span className="text-danger">Errore nel salvataggio</span>
          : <><CornerDownLeft className="size-3" /> Invio · Maiusc+Invio a capo</>}
      </div>
    </div>
  );
}

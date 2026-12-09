import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { api } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { dataChanged } from "../lib/useApi";
import { Button, ErrorBox, Input, Select } from "./ui";

export interface NewDocPreset {
  type?: string; section?: string; status?: string; identity_aspect?: string; title?: string; confidence?: string;
}

const TYPE_SECTION: Record<string, string> = {
  fact: "01_IDENTITY", opinion: "02_MIND", belief: "02_MIND", preference: "09_PREFERENCES", goal: "08_GOALS",
  project: "04_PROJECTS", idea: "12_INBOX", experience: "07_PERSONAL", skill: "03_KNOWLEDGE",
  decision: "10_DECISIONS", person: "13_RELATIONSHIPS", event: "11_TIMELINE", hypothesis: "02_MIND",
  reference: "03_KNOWLEDGE", knowledge: "03_KNOWLEDGE", note: "12_INBOX", system: "00_SYSTEM",
};

export function NewDocDialog({ preset, onClose }: { preset: NewDocPreset | null; onClose: () => void }) {
  const meta = useMeta();
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [type, setType] = useState("note");
  const [section, setSection] = useState("12_INBOX");
  const [eventDate, setEventDate] = useState("");
  const [confidence, setConfidence] = useState("confirmed");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!preset) return;
    const ty = preset.type ?? "note";
    setTitle(preset.title ?? ""); setType(ty); setSection(preset.section ?? TYPE_SECTION[ty] ?? "12_INBOX");
    setConfidence(preset.confidence ?? "confirmed"); setEventDate(""); setErr(null);
  }, [preset]);

  if (!preset) return null;

  const submit = async () => {
    if (!title.trim()) { setErr("Il titolo è obbligatorio."); return; }
    setBusy(true);
    try {
      const doc = await api.create({
        title: title.trim(), type, section, status: preset.status, identity_aspect: preset.identity_aspect,
        event_date: eventDate || undefined, confidence,
      });
      dataChanged();
      onClose();
      nav(`/doc/${encodeURIComponent(doc.id)}?edit=1`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[14vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="animate-in w-[480px] max-w-[92vw] rounded-xl border border-line-strong bg-surface shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-4 h-11">
          <h2 className="text-[13px] font-semibold">Nuovo documento</h2>
          <button onClick={onClose} className="text-subtle hover:text-fg cursor-pointer"><X className="size-4" /></button>
        </div>
        <form className="space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className="block space-y-1">
            <span className="text-[12px] text-muted">Titolo</span>
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[12px] text-muted">Tipo</span>
              <Select className="w-full" value={type} onChange={(e) => { setType(e.target.value); setSection(TYPE_SECTION[e.target.value] ?? section); }}>
                {meta.types.filter((x) => x !== "system").map((x) => <option key={x} value={x}>{label.type(x)}</option>)}
              </Select>
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-muted">Sezione</span>
              <Select className="w-full" value={section} onChange={(e) => setSection(e.target.value)}>
                {meta.sections.filter((s) => s.key !== "99_ASSETS").map((s) => <option key={s.key} value={s.key}>{s.key} · {s.label}</option>)}
              </Select>
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-muted">Certezza</span>
              <Select className="w-full" value={confidence} onChange={(e) => setConfidence(e.target.value)}>
                {meta.confidences.map((c) => <option key={c} value={c}>{label.confidence(c)}</option>)}
              </Select>
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-muted">Data dell'evento (facoltativa)</span>
              <Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            </label>
          </div>
          {err && <ErrorBox message={err} />}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>Annulla</Button>
            <Button type="submit" variant="primary" disabled={busy}>Crea e modifica</Button>
          </div>
        </form>
      </div>
    </div>
  );
}

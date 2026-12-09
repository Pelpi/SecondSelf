import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, docUrl } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { TYPE_SECTION, TypeIcon } from "../lib/types";
import { dataChanged } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Button, ErrorBox, Field, Input, Modal, Select, TagEditor } from "./ui";

export interface NewDocPreset {
  type?: string; section?: string; status?: string; identity_aspect?: string; title?: string; confidence?: string;
  related?: string; tags?: string[];
}

export function NewDocDialog({ preset, onClose }: { preset: NewDocPreset | null; onClose: () => void }) {
  const meta = useMeta();
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [type, setType] = useState("note");
  const [section, setSection] = useState("03_KNOWLEDGE");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [eventDate, setEventDate] = useState("");
  const [confidence, setConfidence] = useState("confirmed");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!preset) return;
    const ty = preset.type ?? "note";
    setTitle(preset.title ?? ""); setType(ty); setSection(preset.section ?? TYPE_SECTION[ty] ?? "03_KNOWLEDGE");
    setConfidence(preset.confidence ?? "confirmed"); setEventDate(""); setCategory(""); setTags(preset.tags ?? []); setErr(null);
  }, [preset]);

  const submit = async () => {
    if (!preset) return;
    if (!title.trim()) { setErr("Il titolo è obbligatorio."); return; }
    setBusy(true);
    try {
      const doc = await api.create({
        title: title.trim(), type, section, status: preset.status, identity_aspect: preset.identity_aspect,
        event_date: eventDate || undefined, confidence, category: category.trim() || undefined, tags,
        related: preset.related ? [preset.related] : [],
      });
      dataChanged();
      onClose();
      nav(`${docUrl(doc.id)}?edit=1`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const types = meta.types.filter((x) => x !== "system");
  return (
    <Modal open={!!preset} onClose={onClose} title="Nuovo documento" width={560}>
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Titolo" placeholder="Titolo del documento"
          className="font-display w-full border-b border-line bg-transparent pb-2 text-[30px] leading-tight outline-none placeholder:text-subtle/70 focus:border-accent" />
        <div>
          <span className="text-[12px] text-muted">Che cosa stai scrivendo?</span>
          <div className="mt-1.5 grid grid-cols-3 gap-1 sm:grid-cols-4">
            {types.map((x) => (
              <button key={x} type="button" onClick={() => { setType(x); setSection(TYPE_SECTION[x] ?? section); }} aria-pressed={type === x}
                className={cn("flex items-center gap-1.5 rounded-[6px] border px-1.5 py-1 text-left text-[12px] cursor-pointer transition-colors",
                  type === x ? "border-accent/50 bg-accent-soft text-fg" : "border-transparent text-muted hover:bg-elevated/60")}>
                <TypeIcon type={x} size="sm" /> <span className="truncate">{label.type(x)}</span>
              </button>
            ))}
          </div>
        </div>
        <details className="group rounded-[6px] border border-line px-3 py-2 open:pb-3">
          <summary className="cursor-pointer select-none text-[12.5px] text-muted marker:text-subtle">
            Dettagli: {meta.sections.find((s) => s.key === section)?.label}{category ? `, ${category}` : ""}, {label.confidence(confidence).toLowerCase()}{tags.length ? `, ${tags.length} tag` : ""}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label="Cartella">
              <Select className="w-full" value={section} onChange={(e) => setSection(e.target.value)}>
                {meta.sections.filter((s) => s.key !== "99_ASSETS" && s.key !== "00_SYSTEM").map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </Select>
            </Field>
            <Field label="Categoria (facoltativa)"><Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder={meta.sections.find((s) => s.key === section)?.label} /></Field>
            <Field label="Certezza">
              <Select className="w-full" value={confidence} onChange={(e) => setConfidence(e.target.value)}>
                {meta.confidences.map((c) => <option key={c} value={c}>{label.confidence(c)}</option>)}
              </Select>
            </Field>
            <Field label="Data dell'evento (facoltativa)"><Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></Field>
            <Field label="Tag" className="col-span-2"><TagEditor tags={tags} onChange={setTags} /></Field>
          </div>
        </details>
        {err && <ErrorBox message={err} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>Annulla</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Creazione…" : "Crea e scrivi"}</Button>
        </div>
      </form>
    </Modal>
  );
}

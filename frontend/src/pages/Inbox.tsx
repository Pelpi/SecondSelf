import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Archive, ArrowRight, CheckCircle2, Eye, Inbox as InboxIcon, RotateCcw, XCircle } from "lucide-react";
import { api, docUrl, type Doc, type DocSummary } from "../lib/api";
import { label, t } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { TYPE_SECTION, TypeIcon } from "../lib/types";
import { dataChanged, useApi, useDataChanged } from "../lib/useApi";
import { cn, formatDate } from "../lib/utils";
import { Markdown } from "../components/Markdown";
import { QuickCapture } from "../components/QuickCapture";
import { motion } from "motion/react";
import { useToast } from "../lib/toast";
import { Badge, Button, Empty, ErrorBox, Field, Input, Loading, PageHeader, Select, StatusBadge, TagEditor } from "../components/ui";

const TABS = ["unprocessed", "in_review", "accepted", "rejected", "archived"] as const;

function Review({ id, onChanged }: { id: string; onChanged: (nextId?: string | null) => void }) {
  const meta = useMeta();
  const nav = useNavigate();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [f, setF] = useState({ title: "", type: "note", section: "03_KNOWLEDGE", category: "", confidence: "confirmed" });
  const [tags, setTags] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { data: categories } = useApi(api.categories);

  useEffect(() => {
    let live = true;
    setDoc(null); setErr(null);
    api.get(id).then((d) => {
      if (!live) return;
      setDoc(d);
      const fm = d.frontmatter;
      const type = String(fm.suggested_type ?? (d.type !== "note" ? d.type : "note"));
      setF({
        title: d.title, type, section: TYPE_SECTION[type] ?? "03_KNOWLEDGE",
        category: String(fm.suggested_category ?? d.category ?? ""), confidence: d.confidence ?? "confirmed",
      });
      setTags(d.tags);
    }).catch((e) => setErr(String(e?.message ?? e)));
    return () => { live = false; };
  }, [id]);

  if (err && !doc) return <ErrorBox message={err} />;
  if (!doc) return <Loading />;
  const st = doc.inbox_status ?? "unprocessed";
  const run = async (fn: () => Promise<unknown>, next?: string | null, done?: string) => {
    setBusy(true); setErr(null);
    try { await fn(); dataChanged(); onChanged(next); if (done) toast({ tone: "ok", text: done }); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-subtle">
            <StatusBadge value={st} /><span>{t().capture[String(doc.frontmatter.capture_kind ?? "note")] ?? "Nota"}, {formatDate(doc.created)}</span>
            {doc.source && !doc.source.startsWith("capture:") && <span className="truncate">da {doc.source}</span>}
          </div>
          <h2 className="font-display mt-2 text-[28px] leading-tight">{doc.title}</h2>
        </div>
        <Link to={docUrl(doc.id)} className="flex shrink-0 items-center gap-1 text-[12px] text-subtle hover:text-fg"><Eye className="size-3.5" /> Apri</Link>
      </div>
      <div className="prose-compact max-h-64 overflow-y-auto rounded-[6px] border border-line bg-bg/40 px-5 py-4">
        {doc.body.trim() ? <Markdown text={doc.body} docPath={doc.path} /> : <span className="text-subtle">Nessun contenuto.</span>}
      </div>

      {st === "accepted" ? (
        <p className="text-[13px] text-muted">Già convertito in documento permanente. <Link to={docUrl(doc.id)} className="text-accent underline">Apri il documento</Link>.</p>
      ) : (
        <div className="space-y-3 rounded-[8px] border border-line bg-surface p-5">
          <div className="font-display text-[20px] leading-none">Mettilo sullo scaffale</div>
          <p className="text-[12px] text-subtle">Suggerimenti calcolati in locale dal tipo di cattura{doc.frontmatter.suggested_type ? ` (tipo suggerito: ${label.type(String(doc.frontmatter.suggested_type))})` : ""}. Nessuna AI: decidi tu. Il file viene spostato, non copiato, e mantiene lo stesso id.</p>
          <Field label="Titolo"><Input value={f.title} onChange={set("title")} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo">
              <Select className="w-full" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, section: TYPE_SECTION[e.target.value] ?? f.section })}>
                {meta.types.filter((x) => x !== "system").map((x) => <option key={x} value={x}>{label.type(x)}</option>)}
              </Select>
            </Field>
            <Field label="Cartella">
              <Select className="w-full" value={f.section} onChange={set("section")}>
                {meta.sections.filter((s) => !["99_ASSETS", "00_SYSTEM", "12_INBOX"].includes(s.key)).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </Select>
            </Field>
            <Field label="Categoria"><Input list="inbox-cats" value={f.category} onChange={set("category")} /></Field>
            <datalist id="inbox-cats">{(categories ?? []).map((c) => <option key={c.category} value={c.category} />)}</datalist>
            <Field label="Certezza">
              <Select className="w-full" value={f.confidence} onChange={set("confidence")}>
                {meta.confidences.map((c) => <option key={c} value={c}>{label.confidence(c)}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Tag"><TagEditor tags={tags} onChange={setTags} /></Field>
          {err && <ErrorBox message={err} />}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="primary" disabled={busy || !f.title.trim()} onClick={() => run(async () => {
              const d = await api.convert(doc.id, { title: f.title.trim(), type: f.type, section: f.section, category: f.category.trim() || undefined, tags, confidence: f.confidence });
              nav(docUrl(d.id));
            }, undefined, "Convertito in documento")}><CheckCircle2 className="size-3.5" /> Converti</Button>
            {st !== "in_review" && <Button disabled={busy} onClick={() => run(() => api.inboxStatus(doc.id, "in_review"), undefined, "Segnato in revisione")}><Eye className="size-3.5" /> In revisione</Button>}
            {st !== "unprocessed" && <Button disabled={busy} onClick={() => run(() => api.inboxStatus(doc.id, "unprocessed"), undefined, "Riportato tra gli elementi da elaborare")}><RotateCcw className="size-3.5" /> Da elaborare</Button>}
            {st !== "rejected" && <Button variant="ghost" disabled={busy} onClick={() => run(() => api.inboxStatus(doc.id, "rejected"), null, "Scartato (resta nella scheda Scartati)")}><XCircle className="size-3.5" /> Scarta</Button>}
            {st !== "archived" && <Button variant="ghost" disabled={busy} onClick={() => run(() => api.inboxStatus(doc.id, "archived"), null, "Archiviato")}><Archive className="size-3.5" /> Archivia</Button>}
          </div>
          <p className="text-[11px] text-subtle">“Scarta” e “Archivia” non cancellano nulla: l'elemento resta nella vault e nelle rispettive schede.</p>
        </div>
      )}
    </div>
  );
}

export function Inbox() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") ?? "unprocessed") as (typeof TABS)[number];
  const selected = params.get("item");
  const [data, setData] = useState<{ items: DocSummary[]; counts: Record<string, number> } | null>(null);
  const load = useCallback(async () => setData(await api.inbox(tab)), [tab]);
  useEffect(() => { setData(null); load(); }, [load]);
  useDataChanged(load);
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    p.delete("capture");
    setParams(p, { replace: true });
  };

  return (
    <div className="mx-auto max-w-[1300px] px-8 py-8">
      <PageHeader kicker="Inbox" title="Il banco dei nuovi arrivi" subtitle="Cattura subito, organizza dopo. Ogni elemento resta qui finché non lo converti, lo scarti o lo archivi: nulla viene eliminato in silenzio." />
      <div className="mb-8 max-w-3xl"><QuickCapture autoFocus={params.get("capture") === "1"} /></div>
      <div className="mb-4 flex flex-wrap gap-1 border-b border-line">
        {TABS.map((s) => (
          <button key={s} onClick={() => set({ tab: s === "unprocessed" ? null : s, item: null })}
            className={cn("relative flex h-9 items-center gap-1.5 px-3 text-[13px] transition-colors cursor-pointer",
              tab === s ? "text-fg" : "text-muted hover:text-fg")} aria-current={tab === s ? "page" : undefined}>
            {label.status(s)} <span className="tnum text-[11px] text-subtle">{data?.counts[s] ?? ""}</span>
            {tab === s && <motion.span layoutId="inbox-tab" className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-accent" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
          </button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="overflow-hidden rounded-[8px] border border-line bg-surface">
          {!data ? <div className="py-10"><Loading /></div> : data.items.length === 0 ? (
            <Empty icon={<InboxIcon className="size-6" />}>{tab === "unprocessed" ? "Il banco è sgombro: tutto elaborato. Quello che annoti con Ctrl J arriva qui." : "Nessun elemento in questa scheda."}</Empty>
          ) : data.items.map((d) => (
            <button key={d.path} onClick={() => set({ item: d.id })}
              className={cn("flex w-full items-start gap-3 border-b border-line px-4 py-3 text-left last:border-0 cursor-pointer transition-colors",
                selected === d.id ? "bg-elevated" : "hover:bg-elevated/50")}>
              <TypeIcon type={d.type === "note" ? "note" : d.type} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="font-read truncate text-[16px]">{d.title}</div>
                {d.excerpt && <p className="mt-0.5 line-clamp-2 text-[12px] text-subtle">{d.excerpt}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-[11px] text-subtle tabular-nums">{formatDate(d.created)}</span>
                {tab === "accepted" && <Badge>{label.type(d.type)}</Badge>}
              </div>
              <ArrowRight className={cn("mt-1 size-3.5 shrink-0 text-subtle", selected !== d.id && "opacity-0")} />
            </button>
          ))}
        </div>
        <div className="lg:sticky lg:top-16 lg:self-start">
          {selected ? <Review key={selected} id={selected} onChanged={(next) => next === null && set({ item: null })} />
            : <div className="font-read rounded-[8px] border border-dashed border-line-strong px-6 py-12 text-center text-[16px] italic text-subtle">Seleziona un elemento per rivederlo e convertirlo in un documento permanente.</div>}
        </div>
      </div>
    </div>
  );
}

// Internationalization. Italian is the initial language; add a dictionary with the
// same shape (e.g. `en`) and register it in `dictionaries` to support another one.

const it = {
  nav: {
    dashboard: "Atrio", identity: "Il ritratto", library: "Il Grande Archivio", projects: "Il Laboratorio",
    timeline: "Le Cronache", graph: "La mappa delle connessioni", favorites: "Preferiti", inbox: "Lo Scriptorium",
    import: "Accettazione", onboarding: "Primi passi", assistant: "Lo Scrittoio del Bibliotecario", settings: "Amministrazione", ai: "Modelli e privacy AI",
  },
  type: {
    fact: "Fatto", opinion: "Opinione", belief: "Convinzione", preference: "Preferenza", goal: "Obiettivo",
    project: "Progetto", idea: "Idea", experience: "Esperienza", skill: "Competenza", decision: "Decisione",
    person: "Persona", event: "Evento", hypothesis: "Ipotesi", reference: "Riferimento",
    knowledge: "Conoscenza", note: "Nota", system: "Sistema",
  } as Record<string, string>,
  status: {
    idea: "Idea", planning: "In pianificazione", planned: "In pianificazione", active: "Attivo", on_hold: "In pausa", completed: "Completato",
    abandoned: "Abbandonato", unknown: "Da confermare", draft: "Bozza", current: "In vigore",
    unprocessed: "Da elaborare", processed: "Elaborato", archived: "Archiviato", superseded: "Superato",
    in_review: "In revisione", accepted: "Accettato", rejected: "Scartato",
  } as Record<string, string>,
  priority: { low: "Bassa", medium: "Media", high: "Alta" } as Record<string, string>,
  capture: {
    note: "Nota rapida", document: "Documento", idea: "Idea", link: "Link / riferimento",
    project_note: "Nota di progetto", decision: "Decisione", info: "Informazione",
  } as Record<string, string>,
  action: {
    create: "creato", update: "modificato", capture: "catturato nell'Inbox", import: "importato",
    archive: "archiviato", restore: "ripristinato", trash: "spostato nel cestino", duplicate: "duplicato",
    relate: "collegato", unrelate: "scollegato", task: "attività aggiornata", convert: "convertito dall'Inbox",
    patch: "metadati aggiornati", onboarding: "bozza creata", inbox_in_review: "messo in revisione",
    inbox_rejected: "scartato", inbox_archived: "archiviato dall'Inbox", inbox_unprocessed: "riportato in Inbox",
  } as Record<string, string>,
  confidence: {
    confirmed: "Confermato", extracted: "Estratto da fonte", inferred: "Interpretazione AI",
    unverified: "Da verificare", outdated: "Superato",
  } as Record<string, string>,
  confidenceHelp: {
    confirmed: "Confermato esplicitamente da te.",
    extracted: "Estratto da un documento o da una conversazione.",
    inferred: "Interpretazione generata da un'AI: non è un fatto confermato.",
    unverified: "Ipotesi o informazione provvisoria: va confermata.",
    outdated: "Era vero in passato, non è più attuale. Conservato per lo storico.",
  } as Record<string, string>,
  aspect: {
    who_i_am: "Chi sono", background: "Background", education: "Formazione",
    professional_experience: "Esperienza professionale", interests: "Interessi", personality: "Personalità",
    values: "Valori", ambitions: "Ambizioni", strengths: "Punti di forza", weaknesses: "Punti deboli",
    learning_preferences: "Come imparo", aesthetic_preferences: "Preferenze estetiche",
    thinking_style: "Stile di pensiero", philosophy: "Filosofia personale",
  } as Record<string, string>,
  rel: {
    related: "correlato", mentions: "menziona", part_of: "fa parte di", supports: "supporta",
    contradicts: "contraddice", affects: "influenza", uses: "usa", involves: "coinvolge",
    inspired_by: "ispirato da", depends_on: "dipende da", derived_from: "deriva da",
  } as Record<string, string>,
  common: {
    search: "Cerca", searchPlaceholder: "Cerca in tutta la conoscenza…", new: "Nuovo", save: "Salva",
    cancel: "Annulla", edit: "Modifica", delete: "Sposta nel cestino", empty: "Niente da mostrare.",
    loading: "Caricamento…", missing: "Informazione mancante", create: "Crea", open: "Apri",
    capturePlaceholder: "Cattura un pensiero, un'idea, un appunto… (Invio per salvare nell'Inbox)",
    captured: "Salvato nell'Inbox", phase3: "Fase 3",
  },
};

export type Dict = typeof it;
const dictionaries: Record<string, Dict> = { it };
let current: Dict = it;

export function setLanguage(lang: string) {
  current = dictionaries[lang] ?? it;
}

export const t = () => current;

export const label = {
  type: (v?: string | null) => (v ? current.type[v] ?? v : "—"),
  status: (v?: string | null) => (v ? current.status[v] ?? v : "—"),
  confidence: (v?: string | null) => (v ? current.confidence[v] ?? v : "—"),
  aspect: (v?: string | null) => (v ? current.aspect[v] ?? v : "—"),
  priority: (v?: string | null) => (v ? current.priority[v] ?? v : "—"),
  rel: (v?: string | null) => (v ? current.rel[v] ?? v : "—"),
  action: (v?: string | null) => (v ? current.action[v] ?? v : "—"),
};

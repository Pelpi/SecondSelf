import { Bot, Network } from "lucide-react";
import { t } from "../lib/i18n";

const content = {
  graph: {
    icon: Network, title: t().nav.graph,
    text: "Il grafo interattivo (React Flow) arriva nella Fase 3. I collegamenti sono già registrati oggi: campo `related` nel frontmatter e link [[id]] nel testo. Li vedi nella pagina di ogni documento (collegamenti e backlink) e nella dashboard.",
  },
  assistant: {
    icon: Bot, title: t().nav.assistant,
    text: "L'assistente AI arriva nella Fase 3, con adattatori per Claude, OpenAI, Gemini, endpoint compatibili e Ollama. Oggi l'applicazione è in modalità LOCALE: nessun dato lascia questo computer. Le chiavi API verranno salvate solo nella cartella di stato locale, mai nella vault sincronizzata.",
  },
};

export function PhaseNotice({ which }: { which: keyof typeof content }) {
  const c = content[which];
  return (
    <div className="mx-auto max-w-2xl px-8 py-24 text-center animate-in">
      <c.icon className="mx-auto size-8 text-subtle" strokeWidth={1.5} />
      <h1 className="mt-4 text-lg font-semibold">{c.title}</h1>
      <p className="mt-1 text-[12px] uppercase tracking-wider text-accent">Non ancora disponibile · {t().common.phase3}</p>
      <p className="mt-4 text-[13px] leading-relaxed text-muted">{c.text}</p>
    </div>
  );
}

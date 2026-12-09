import { Bot } from "lucide-react";
import { t } from "../lib/i18n";

const content = {
  assistant: {
    icon: Bot, title: t().nav.assistant,
    text: "L'assistente AI arriva nella Fase 3, con adattatori per Claude, OpenAI, Gemini, endpoint compatibili e Ollama. Oggi l'applicazione è in modalità LOCALE: nessun dato lascia questo computer. Le chiavi API verranno salvate solo nella cartella di stato locale, mai nella vault sincronizzata.",
  },
};

export function PhaseNotice({ which }: { which: keyof typeof content }) {
  const c = content[which];
  return (
    <div className="mx-auto max-w-2xl px-8 py-24 text-center">
      <c.icon className="mx-auto size-8 text-subtle" strokeWidth={1.25} />
      <h1 className="font-display mt-5 text-[44px] leading-none">{c.title}</h1>
      <p className="mt-3 text-[13px] text-accent">Non ancora disponibile: arriva con la {t().common.phase3}.</p>
      <p className="font-read mt-6 text-[17px] leading-relaxed text-muted">{c.text}</p>
    </div>
  );
}

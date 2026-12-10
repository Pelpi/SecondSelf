import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { ApprovalNeeded, type Preview } from "../lib/ai";
import { Button, Modal } from "./ui";

type Runner = <T>(fn: (approved: boolean) => Promise<T>) => Promise<T | null>;
const Ctx = createContext<Runner>(async (fn) => fn(false));

/**
 * Assisted mode: an operation that would send personal content to an external
 * provider is first attempted without approval; the server answers with a preview
 * of exactly what would leave the computer, and only an explicit click retries it.
 */
export function ApprovalProvider({ children }: { children: ReactNode }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const run: Runner = useCallback(async (fn) => {
    try {
      return await fn(false);
    } catch (e) {
      if (!(e instanceof ApprovalNeeded)) throw e;
      setPreview(e.preview);
      const ok = await new Promise<boolean>((res) => { resolver.current = res; });
      setPreview(null);
      return ok ? fn(true) : null;
    }
  }, []);

  const close = (ok: boolean) => { resolver.current?.(ok); resolver.current = null; };

  return (
    <Ctx.Provider value={run}>
      {children}
      <Modal open={!!preview} onClose={() => close(false)} title="Invio a un servizio esterno" width={520}>
        {preview && (
          <div className="space-y-4 p-5 text-[13.5px] leading-relaxed">
            <p className="flex gap-2 text-muted"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" />
              Sei in modalità assistita. Questa operazione ({preview.operation}) invierà a <b className="text-fg">{preview.provider}</b>
              {preview.model ? <> ({preview.model})</> : null} solo quanto segue.</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[6px] border border-line bg-elevated/40 p-3 text-[13px]">
              <dt className="text-subtle">Passaggi</dt><dd className="tnum">{preview.passages}</dd>
              <dt className="text-subtle">Caratteri</dt><dd className="tnum">{preview.characters.toLocaleString("it-IT")} (circa {preview.estimated_tokens.toLocaleString("it-IT")} token)</dd>
              {!!preview.history_messages && <><dt className="text-subtle">Messaggi precedenti</dt><dd className="tnum">{preview.history_messages}</dd></>}
              {!!preview.withheld && <><dt className="text-subtle">Esclusi</dt><dd>{preview.withheld} passaggi privati o oltre il limite non verranno inviati</dd></>}
              <dt className="text-subtle">Documenti</dt>
              <dd>{preview.documents.length ? preview.documents.join(", ") : "nessuno"}</dd>
            </dl>
            {preview.note && <p className="text-[12.5px] text-subtle">{preview.note}</p>}
            <p className="text-[12.5px] text-subtle">Le chiavi API non vengono mai mostrate né registrate. L'operazione viene annotata nel registro delle attività AI.</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => close(false)}>Annulla</Button>
              <Button autoFocus variant="primary" onClick={() => close(true)}>Approva e invia</Button>
            </div>
          </div>
        )}
      </Modal>
    </Ctx.Provider>
  );
}

export const useApproval = () => useContext(Ctx);

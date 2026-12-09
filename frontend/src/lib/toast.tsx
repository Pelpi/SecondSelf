import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, X } from "lucide-react";
import { cn } from "./utils";

interface Toast { id: number; text: ReactNode; tone: "ok" | "error"; action?: { label: string; run: () => void } }
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});

/** Discreet confirmations at the bottom of the screen; announced to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq.current;
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), t.tone === "error" ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2" role="status" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto flex items-center gap-3 rounded-full border border-line-strong bg-surface py-1.5 pl-2 pr-3 text-[13px] shadow-[0_16px_40px_-18px_rgb(0_0_0/0.45)]">
              <span className={cn("flex size-5 items-center justify-center rounded-full", t.tone === "ok" ? "bg-accent text-bg" : "bg-danger text-bg")}>
                {t.tone === "ok" ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
              </span>
              <span>{t.text}</span>
              {t.action && <button onClick={t.action.run} className="font-medium text-accent hover:underline cursor-pointer">{t.action.label}</button>}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

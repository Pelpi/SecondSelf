import { useNavigate } from "react-router-dom";
import { useToast } from "../lib/toast";
import { QuickCapture } from "./QuickCapture";
import { Modal } from "./ui";

/** Global capture: write it down now, decide where it belongs later (in the Inbox). */
export function CaptureDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const nav = useNavigate();
  return (
    <Modal open={open} onClose={onClose} title="Annota un pensiero" width={600}>
      <div className="space-y-3 p-5">
        <p className="text-[12.5px] text-muted">Finisce nell'Inbox così com'è. Tipo, cartella e collegamenti li decidi dopo, quando lo rivedi.</p>
        <QuickCapture autoFocus onCaptured={(id) => {
          onClose();
          toast({ tone: "ok", text: "Annotato nell'Inbox", action: { label: "Rivedi", run: () => nav(`/inbox?item=${encodeURIComponent(id)}`) } });
        }} />
      </div>
    </Modal>
  );
}

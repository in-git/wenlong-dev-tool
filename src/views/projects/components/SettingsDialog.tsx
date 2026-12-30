import { useEffect, useState } from "react";
import { version } from "../../../../package.json";
import { isAutostartEnabled, setAutostart } from "../../../api";
import type { Notify } from "../hooks/useProjects";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "../../../components/ui/dialog";

interface Props {
  open: boolean;
  onClose: () => void;
  notify: Notify;
}

export default function SettingsDialog({ open, onClose, notify }: Props) {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void isAutostartEnabled()
      .then(setEnabled)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open]);

  const toggle = async () => {
    const next = !enabled;
    setEnabled(next);
    try {
      await setAutostart(next);
    } catch (error) {
      setEnabled(!next);
      notify(String(error), "error");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>设置</DialogTitle>
        <div className="flex items-center justify-between gap-4 py-2">
          <span className="text-[13px] text-ink">开机启动</span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="开机启动"
            disabled={loading}
            onClick={() => void toggle()}
            className={`relative h-5 w-9 shrink-0 rounded-full border-0 transition-colors duration-150 disabled:opacity-50 ${
              enabled ? "bg-accent" : "bg-pill"
            }`}
          >
            <span
              className={`absolute top-[2px] size-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-150 ${
                enabled ? "translate-x-[19px]" : "translate-x-[2px]"
              }`}
            />
          </button>
        </div>
        <div className="mt-1 flex items-center justify-between border-t border-line pt-3 text-[12px] text-ink-3">
          <span>版本</span>
          <span className="font-mono">v{version}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

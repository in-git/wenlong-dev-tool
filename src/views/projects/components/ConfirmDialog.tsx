import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "../../../components/ui/dialog";

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "删除",
  onClose,
  onConfirm,
}: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="m-0 text-[13px] leading-[1.55] text-ink-2">
          {message}
        </DialogDescription>
        <DialogFooter>
          <button
            className="inline-flex h-7 items-center justify-center gap-[6px] whitespace-nowrap rounded-[7px] border border-line-strong bg-surface px-[13px] text-[12.5px] font-medium text-ink transition-[background,filter,box-shadow] duration-[120ms] enabled:hover:bg-hover"
            onClick={onClose}
          >
            取消
          </button>
          <button
            className="inline-flex h-7 items-center justify-center gap-[6px] whitespace-nowrap rounded-[7px] border border-transparent bg-[rgba(255,59,48,0.1)] px-[13px] text-[12.5px] font-medium text-red transition-[background,filter,box-shadow] duration-[120ms] enabled:hover:bg-[rgba(255,59,48,0.16)]"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

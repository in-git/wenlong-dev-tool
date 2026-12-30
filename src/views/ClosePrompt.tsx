import { hideMainWindow, quitApp } from "../api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "../components/ui/dialog";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function ClosePrompt({ open, onClose }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>关闭项目管理器</DialogTitle>
        <DialogDescription className="m-0 text-[13px] leading-[1.55] text-ink-2">
          关闭界面不会停止正在运行的项目。选择「后台运行」将从托盘继续驻留；选择「退出程序」会关闭项目管理器，项目仍在后台继续运行。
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
            onClick={() => void quitApp()}
          >
            退出程序
          </button>
          <button
            className="inline-flex h-7 items-center justify-center gap-[6px] whitespace-nowrap rounded-[7px] border border-transparent bg-accent px-[13px] text-[12.5px] font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.14)] transition-[background,filter,box-shadow] duration-[120ms] enabled:hover:brightness-106 enabled:active:brightness-94"
            onClick={() => {
              void hideMainWindow();
              onClose();
            }}
          >
            后台运行
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

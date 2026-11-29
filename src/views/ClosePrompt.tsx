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
        <DialogTitle>关闭工具箱</DialogTitle>
        <DialogDescription className="modal-text">
          关闭界面不会停止正在运行的项目。选择「后台运行」将从托盘继续驻留；选择「退出程序」会关闭工具箱，项目仍在后台继续运行。
        </DialogDescription>
        <DialogFooter>
          <button className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-danger" onClick={() => void quitApp()}>
            退出程序
          </button>
          <button
            className="btn btn-primary"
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

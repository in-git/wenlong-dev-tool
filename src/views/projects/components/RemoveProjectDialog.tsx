import { projectLabel } from "../../../kinds";
import type { Project } from "../../../types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "../../../components/ui/dialog";

interface Props {
  project: Project | null;
  onClose: () => void;
  onConfirm: () => void;
}

export default function RemoveProjectDialog({ project, onClose, onConfirm }: Props) {
  return (
    <Dialog
      open={project !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>删除项目</DialogTitle>
        <DialogDescription className="modal-text">
          确定从工具箱移除「{project ? projectLabel(project) : ""}」吗？若项目正在运行会先终止进程，项目文件不会被删除。
        </DialogDescription>
        <DialogFooter>
          <button className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-danger" onClick={onConfirm}>
            删除
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

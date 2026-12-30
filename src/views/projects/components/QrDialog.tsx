import { QRCodeSVG } from "qrcode.react";
import { projectLabel } from "../../../kinds";
import type { Project } from "../../../types";
import { useProjectShareUrl } from "../hooks/useProjectUrl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../../components/ui/dialog";

interface Props {
  project: Project | null;
  onClose: () => void;
}

export default function QrDialog({ project, onClose }: Props) {
  const url = useProjectShareUrl(project?.port, project?.basePath);

  return (
    <Dialog
      open={project !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>扫码打开</DialogTitle>
        <DialogDescription className="sr-only">
          使用手机扫描二维码打开本地服务
        </DialogDescription>
        {project && url ? (
          <div className="flex flex-col items-center gap-[10px] px-1 pb-[2px] pt-1">
            <div className="rounded-[10px] bg-white p-[10px] leading-none shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]">
              <QRCodeSVG
                value={url}
                size={160}
                bgColor="#ffffff"
                fgColor="#000000"
              />
            </div>
            <div className="select-text font-mono text-[11.5px] text-ink-2">{url}</div>
            <div className="text-[11px] text-ink-3">{projectLabel(project)}</div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

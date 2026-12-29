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
  const url = useProjectShareUrl(project?.port);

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
          <div className="qr-preview">
            <div className="qr-box">
              <QRCodeSVG
                value={url}
                size={160}
                bgColor="#ffffff"
                fgColor="#000000"
              />
            </div>
            <div className="qr-url">{url}</div>
            <div className="qr-hint">{projectLabel(project)}</div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

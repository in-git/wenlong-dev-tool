import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "../../../components/ui/dialog";
import type { Project } from "../../../types";

interface Props {
  project: Project | null;
  onClose: () => void;
  onSave: (project: Project, alias: string | null) => void;
}

export default function AliasDialog({ project, onClose, onSave }: Props) {
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (project) setDraft(project.alias ?? "");
  }, [project?.id, project?.alias]);

  const submit = () => {
    if (!project) return;
    const alias = draft.trim();
    onSave(project, alias || null);
    onClose();
  };

  return (
    <Dialog
      open={project !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>编辑别名</DialogTitle>
        <input
          autoFocus
          className="h-8 w-full rounded-[7px] border border-line bg-input px-[10px] font-sans text-[13px] text-ink outline-none focus:border-accent focus:shadow-[0_0_0_3px_var(--wl-accent-soft)]"
          value={draft}
          placeholder={project?.name}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
          }}
        />
        <DialogFooter>
          <button
            className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded-[7px] border border-line-strong bg-surface px-[13px] text-[12.5px] font-medium text-ink transition-[background,filter,box-shadow] duration-[120ms] hover:bg-hover"
            onClick={onClose}
          >
            取消
          </button>
          <button
            className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded-[7px] border border-transparent bg-accent px-[13px] text-[12.5px] font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.14)] transition-[background,color] duration-[120ms] hover:brightness-106"
            onClick={submit}
          >
            保存
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

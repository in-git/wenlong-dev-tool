import { FolderPlus } from "lucide-react";

interface Props {
  onPick: () => void;
}

export default function EmptyState({ onPick }: Props) {
  return (
    <button
      className="mt-[6px] flex w-full min-h-[380px] flex-col items-center justify-center gap-1 rounded-[16px] border-[1.5px] border-dashed border-line-strong bg-transparent text-ink transition-[background,border-color] duration-150 hover:border-accent hover:bg-[rgba(0,122,255,0.04)]"
      onClick={onPick}
    >
      <div className="mb-[10px] grid size-[58px] place-items-center rounded-[16px] bg-accent-soft text-accent">
        <FolderPlus size={26} strokeWidth={1.6} />
      </div>
      <h2 className="m-0 text-[17px] font-semibold tracking-[-0.01em]">把项目拖进来</h2>
      <p className="mx-0 mb-3 mt-[2px] text-[12px] text-ink-2">
        支持 Java、Node.js、Python、Rust、Go、PHP、.NET 等项目
      </p>
      <span className="text-[12px] font-medium text-accent">或点击选择文件夹</span>
    </button>
  );
}

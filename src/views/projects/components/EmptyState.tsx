import { FolderPlus } from "lucide-react";

interface Props {
  onPick: () => void;
}

export default function EmptyState({ onPick }: Props) {
  return (
    <button className="empty" onClick={onPick}>
      <div className="empty-icon">
        <FolderPlus size={26} strokeWidth={1.6} />
      </div>
      <h2>把项目拖进来</h2>
      <p>支持 Java、Node.js、Python、Rust、Go、PHP、.NET 等项目</p>
      <span className="empty-action">或点击选择文件夹</span>
    </button>
  );
}

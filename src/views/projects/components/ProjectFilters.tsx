import { Boxes, Folder, FolderPlus, Info, Trash2 } from "lucide-react";
import Tip from "../../../components/Tip";
import { folderName, normalizePath } from "../../../kinds";

interface Props {
  total: number;
  roots: string[];
  rootCounts: Record<string, number>;
  selectedRoot: string | null;
  onSelectRoot: (root: string | null) => void;
  onOpenRoot: (root: string) => void;
  onRemoveRoot: (root: string) => void;
  onAddFolder: () => void;
}

export default function ProjectFilters({
  total,
  roots,
  rootCounts,
  selectedRoot,
  onSelectRoot,
  onOpenRoot,
  onRemoveRoot,
  onAddFolder,
}: Props) {
  return (
    <aside className="sidebar">
      <div className="side-header">
        <span className="side-title">项目</span>
        <span className="side-total">{total}</span>
      </div>

      <nav className="nav">
        <button
          className={`nav-item${selectedRoot === null ? " active" : ""}`}
          onClick={() => onSelectRoot(null)}
        >
          <Boxes size={15} strokeWidth={1.9} />
          <span>全部项目</span>
          <span className="nav-count">{total}</span>
        </button>
      </nav>

      <div className="side-header side-section">
        <span className="side-title">文件夹</span>
        <Tip label="添加文件夹" placement="right">
          <button className="side-add" onClick={onAddFolder} aria-label="添加文件夹">
            <FolderPlus size={14} />
          </button>
        </Tip>
      </div>

      <nav className="nav side-folders">
        {roots.map((root) => (
          <div
            key={root}
            className={`nav-folder${selectedRoot === root ? " active" : ""}`}
          >
            <button
              className="nav-item"
              onClick={() => onSelectRoot(root)}
              title={root}
            >
              <Folder size={15} strokeWidth={1.9} />
              <span className="nav-label">{folderName(root)}</span>
              <span className="nav-count">{rootCounts[normalizePath(root).toLowerCase()] ?? 0}</span>
            </button>
            <div className="nav-folder-actions">
              <Tip label="文件夹详情" placement="right">
                <button className="nav-mini" onClick={() => onOpenRoot(root)} aria-label="文件夹详情">
                  <Info size={12} />
                </button>
              </Tip>
              <Tip label="移除文件夹" placement="right">
                <button className="nav-mini danger" onClick={() => onRemoveRoot(root)} aria-label="移除文件夹">
                  <Trash2 size={12} />
                </button>
              </Tip>
            </div>
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <span>版本 0.1.0</span>
      </div>
    </aside>
  );
}

import type { ReactNode } from "react";
import { ChevronRight, Folder, Info, Play, Square, Trash2 } from "lucide-react";
import { shortPath } from "../../../kinds";
import type { Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";

interface Props {
  path: string;
  name: string;
  projects: Project[];
  runs: Record<string, RunState>;
  expanded: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onStartAll: () => void;
  onStopAll: () => void;
  onRemove: () => void;
  dragHandle?: ReactNode;
  children: ReactNode;
}

export default function FolderCard({
  path,
  name,
  projects,
  runs,
  expanded,
  onToggle,
  onOpen,
  onStartAll,
  onStopAll,
  onRemove,
  dragHandle,
  children,
}: Props) {
  const running = projects.filter((project) => {
    const status = runs[project.id]?.status ?? "stopped";
    return status !== "stopped" && status !== "error";
  }).length;
  const startable = projects.filter((project) => {
    const status = runs[project.id]?.status ?? "stopped";
    return status === "stopped" || status === "error";
  }).length;

  return (
    <section className="folder-card">
      <div className="folder-head">
        <Tip label={expanded ? "折叠文件夹" : "展开文件夹"} placement="bottom">
          <button
            className={`folder-toggle${expanded ? " open" : ""}`}
            onClick={onToggle}
            aria-label={expanded ? "折叠文件夹" : "展开文件夹"}
          >
            <ChevronRight size={15} />
          </button>
        </Tip>

        <div className="folder-badge">
          <Folder size={16} />
        </div>

        <button className="folder-title" onClick={onToggle} title={path}>
          <h3>{name}</h3>
          <span className="folder-path">{shortPath(path, 80)}</span>
        </button>

        <span className="meta-chip">{projects.length} 个项目</span>
        {running > 0 ? <span className="folder-running">{running} 运行中</span> : null}

        <div className="folder-actions">
          {dragHandle}
          <Tip label="一键启动所有子项目" placement="bottom">
            <button className="icon-btn" disabled={startable === 0} onClick={onStartAll}>
              <Play size={12} fill="currentColor" />
            </button>
          </Tip>
          <Tip label="一键停止所有子项目" placement="bottom">
            <button className="icon-btn danger" disabled={running === 0} onClick={onStopAll}>
              <Square size={11} fill="currentColor" />
            </button>
          </Tip>
          <Tip label="文件夹详情" placement="bottom">
            <button className="icon-btn" onClick={onOpen}>
              <Info size={14} />
            </button>
          </Tip>
          <Tip label="删除文件夹" placement="bottom">
            <button className="icon-btn danger" onClick={onRemove}>
              <Trash2 size={13} />
            </button>
          </Tip>
        </div>
      </div>

      {expanded ? <div className="folder-body">{children}</div> : null}
    </section>
  );
}

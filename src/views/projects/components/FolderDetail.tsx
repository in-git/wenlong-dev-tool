import { Folder, FolderOpen, Loader2, Play, Square, X } from "lucide-react";
import { kindMeta, projectLabel } from "../../../kinds";
import type { Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";
import StatusIcon from "../../../components/StatusIcon";

interface Props {
  name: string;
  path: string;
  projects: Project[];
  runs: Record<string, RunState>;
  onClose: () => void;
  onOpenProject: (id: string) => void;
  onStartAll: () => void;
  onStopAll: () => void;
  onStartProject: (id: string) => void;
  onStopProject: (id: string) => void;
  onReveal: () => void;
}

export default function FolderDetail({
  name,
  path,
  projects,
  runs,
  onClose,
  onOpenProject,
  onStartAll,
  onStopAll,
  onStartProject,
  onStopProject,
  onReveal,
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
    <aside className="drawer" onClick={(event) => event.stopPropagation()}>
      <div className="drawer-head">
        <div className="tile sm folder-tint">
          <Folder size={17} />
        </div>
        <div className="drawer-title">
          <h2 title={path}>{name}</h2>
          <span className="folder-summary">
            {projects.length} 个项目 · {running} 个运行中
          </span>
        </div>
        <div className="drawer-actions">
          <Tip label="打开目录" placement="bottom">
            <button className="icon-btn" onClick={onReveal}>
              <FolderOpen size={14} />
            </button>
          </Tip>
        </div>
        <button className="ghost-icon" onClick={onClose} aria-label="关闭">
          <X size={15} />
        </button>
      </div>

      <div className="drawer-scroll">
        <div className="info-grid">
          <div>
            <label>项目数量</label>
            <span>{projects.length}</span>
          </div>
          <div>
            <label>运行中</label>
            <span>{running}</span>
          </div>
          <div>
            <label>已停止</label>
            <span>{projects.length - running}</span>
          </div>
          <div className="wide">
            <label>路径</label>
            <span className="path-text" title={path}>
              {path}
            </span>
          </div>
        </div>

        <div className="section-title row">
          <span>批量操作</span>
        </div>
        <div className="folder-batch">
          <button className="btn btn-primary" disabled={startable === 0} onClick={onStartAll}>
            <Play size={13} fill="currentColor" />
            一键启动
          </button>
          <button className="btn btn-secondary" disabled={running === 0} onClick={onStopAll}>
            <Square size={11} fill="currentColor" />
            一键停止
          </button>
        </div>

        <div className="section-title">子项目</div>
        <div className="folder-project-list">
          {projects.map((project) => {
            const meta = kindMeta(project.kind);
            const run = runs[project.id];
            const status = run?.status ?? "stopped";
            const busy =
              status === "starting" || status === "installing" || status === "stopping";
            const active =
              status === "running" ||
              status === "starting" ||
              status === "installing" ||
              status === "stopping";

            return (
              <div className="folder-project-row" key={project.id}>
                <div className="folder-project-mark" style={{ background: meta.color }}>
                  {meta.mark}
                </div>
                <button
                  className="folder-project-info"
                  onClick={() => onOpenProject(project.id)}
                  title={project.path}
                >
                  <strong>{projectLabel(project)}</strong>
                  <span>
                    {meta.label}
                    {project.port ? ` · :${project.port}` : ""}
                  </span>
                </button>
                <StatusIcon status={status} exitCode={run?.exitCode} placement="bottom" />
                {busy ? (
                  <button className="icon-btn" disabled>
                    <Loader2 size={13} className="spin" />
                  </button>
                ) : active ? (
                  <Tip label="停止" placement="bottom">
                    <button className="icon-btn danger" onClick={() => onStopProject(project.id)}>
                      <Square size={12} fill="currentColor" />
                    </button>
                  </Tip>
                ) : (
                  <Tip label="启动" placement="bottom">
                    <button
                      className="icon-btn primary"
                      onClick={() => onStartProject(project.id)}
                    >
                      <Play size={12} fill="currentColor" />
                    </button>
                  </Tip>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

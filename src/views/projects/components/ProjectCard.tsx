import { useEffect, useState, type ReactNode } from "react";
import { Copy, ExternalLink, FolderOpen, Loader2, Play, QrCode, RotateCw, Square, Trash2 } from "lucide-react";
import { kindMeta, projectLabel, shortPath } from "../../../kinds";
import type { Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";
import StatusIcon from "../../../components/StatusIcon";
import { useProjectUrl } from "../hooks/useProjectUrl";

interface Props {
  project: Project;
  run?: RunState;
  onSelect: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onRestart: (id: string) => void;
  onRemove: (project: Project) => void;
  onOpenLink: (project: Project) => void;
  onReveal: (project: Project) => void;
  onCopyPath: (project: Project) => void;
  onShowQr: (project: Project) => void;
  dragHandle?: ReactNode;
}

export default function ProjectCard({
  project,
  run,
  onSelect,
  onStart,
  onStop,
  onRestart,
  onRemove,
  onOpenLink,
  onReveal,
  onCopyPath,
  onShowQr,
  dragHandle,
}: Props) {
  const meta = kindMeta(project.kind);
  const status = run?.status ?? "stopped";
  const busy = status === "starting" || status === "installing" || status === "stopping";
  const active = status === "running" || status === "starting";
  const link = useProjectUrl(project.port);

  const startedAt = run?.startedAt;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const duration = startedAt ? formatDuration(now - startedAt) : null;

  return (
    <article className={`card${active ? " is-running" : ""}`} onClick={() => onSelect(project.id)}>
      <div className="card-top">
        <div className="tile" style={{ background: meta.color }}>
          {meta.mark}
        </div>

        <div className="card-head">
          <div className="card-title-row">
            <h3 title={project.name}>{projectLabel(project)}</h3>
            {duration ? (
              <span className="run-duration" title="运行时长">
                {duration}
              </span>
            ) : null}
            <StatusIcon status={status} exitCode={run?.exitCode} />
          </div>

          <div className="card-meta">
            <span className="meta-chip">{meta.label}</span>
            {project.framework ? <span className="meta-chip">{project.framework}</span> : null}
            {project.port ? <span className="meta-chip accent">:{project.port}</span> : null}
            {project.version ? <span className="meta-chip">v{project.version}</span> : null}
            {project.scripts.length > 0 ? (
              <span className="meta-chip">{project.scripts.length} 个脚本</span>
            ) : null}
          </div>

          <div className="card-path" title={project.path}>
            <span>{shortPath(project.path, 96)}</span>
            <Tip label="复制路径" placement="bottom">
              <button
                className="copy-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  onCopyPath(project);
                }}
              >
                <Copy size={11} />
              </button>
            </Tip>
          </div>
        </div>

        <div className="card-actions" onClick={(e) => e.stopPropagation()}>
          {dragHandle}
          <Tip label="打开目录" placement="bottom">
            <button className="icon-btn" onClick={() => onReveal(project)}>
              <FolderOpen size={14} />
            </button>
          </Tip>
          <Tip label="删除项目" placement="bottom">
            <button className="icon-btn danger" onClick={() => onRemove(project)}>
              <Trash2 size={13} />
            </button>
          </Tip>
          {busy ? (
            <button className="icon-btn" disabled>
              <Loader2 size={14} className="spin" />
            </button>
          ) : active ? (
            <>
              {project.kind === "node" && project.port ? (
                <Tip label={`打开 ${link}`} placement="bottom">
                  <button className="icon-btn" onClick={() => onOpenLink(project)}>
                    <ExternalLink size={14} />
                  </button>
                </Tip>
              ) : null}
              {project.port && status === "running" && run?.ready ? (
                <Tip label="查看链接二维码" placement="bottom">
                  <button className="icon-btn" onClick={() => onShowQr(project)}>
                    <QrCode size={14} />
                  </button>
                </Tip>
              ) : null}
              <Tip label="重启" placement="bottom">
                <button className="icon-btn" onClick={() => onRestart(project.id)}>
                  <RotateCw size={14} />
                </button>
              </Tip>
              <Tip label="停止" placement="bottom">
                <button className="icon-btn danger" onClick={() => onStop(project.id)}>
                  <Square size={13} fill="currentColor" />
                </button>
              </Tip>
            </>
          ) : (
            <Tip label="启动" placement="bottom">
              <button className="icon-btn primary" onClick={() => onStart(project.id)}>
                <Play size={13} fill="currentColor" />
              </button>
            </Tip>
          )}
        </div>
      </div>
    </article>
  );
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

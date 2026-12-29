import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Copy,
  ExternalLink,
  FolderOpen,
  Loader2,
  Play,
  Power,
  QrCode,
  RotateCw,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { formatTime, kindMeta, projectLabel, shortPath } from "../../../kinds";
import type { LogLine, Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";
import StatusIcon, { STATUS_META } from "../../../components/StatusIcon";
import { useProjectShareUrl, useProjectUrl } from "../hooks/useProjectUrl";

interface Props {
  project: Project;
  run?: RunState;
  logs: LogLine[];
  onSelect: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onRestart: (id: string) => void;
  onRemove: (project: Project) => void;
  onOpenLink: (project: Project) => void;
  onReveal: (project: Project) => void;
  onCopyPath: (project: Project) => void;
  onShowQr: (project: Project) => void;
  onRunScript: (id: string, command: string, port: number | null) => void;
  dragHandle?: ReactNode;
}

function ProjectCard({
  project,
  run,
  logs,
  onSelect,
  onStart,
  onStop,
  onRestart,
  onRemove,
  onOpenLink,
  onReveal,
  onCopyPath,
  onShowQr,
  onRunScript,
  dragHandle,
}: Props) {
  const meta = kindMeta(project.kind);
  const status = run?.status ?? "stopped";
  const busy = status === "starting" || status === "installing" || status === "stopping";
  const active = status === "running" || status === "starting";
  const running = status === "running";
  const pending = status === "starting" || status === "installing" || status === "stopping";
  const failed = status === "error";
  const link = useProjectUrl(project.port);
  const shareUrl = useProjectShareUrl(project.port);

  const startedAt = run?.startedAt;
  const [now, setNow] = useState(() => Date.now());
  const consoleRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  useEffect(() => {
    if (running) stickRef.current = true;
  }, [running]);

  useEffect(() => {
    const el = consoleRef.current;
    if (el && stickRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  const duration = running && startedAt ? formatDuration(now - startedAt) : null;
  const command = run?.command || project.startCommand;

  return (
    <article
      className={`card${active ? " is-running" : ""}`}
      data-status={status}
      onClick={() => onSelect(project.id)}
    >
      <div className="card-monitor">
        <div className="card-screen">
          {running ? (
            <>
              <div className="screen-bar">
                <span className="screen-dot" />
                <span className="screen-state">{STATUS_META[status].label}</span>
                <span className="screen-cmd" title={`cmd /C ${command}`}>
                  cmd /C {command}
                </span>
                {duration ? (
                  <span className="screen-time" title="运行时长">
                    {duration}
                  </span>
                ) : null}
              </div>
              <div
                className="screen-logs"
                ref={consoleRef}
                onScroll={(event) => {
                  const el = event.currentTarget;
                  stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
                }}
              >
                {logs.map((log, i) => (
                  <div key={`${log.ts}-${i}`} className={`log-line ${log.stream}`}>
                    <span className="log-time">{formatTime(log.ts)}</span>
                    <span className="log-text">{log.line}</span>
                  </div>
                ))}
              </div>
            </>
          ) : pending ? (
            <div className="screen-pending">
              <Loader2 size={22} className="spin" />
              <span className="screen-pending-title">{STATUS_META[status].label}…</span>
              <span className="screen-pending-cmd">cmd /C {command}</span>
            </div>
          ) : failed ? (
            <div className="screen-failed">
              <TriangleAlert size={22} />
              <span className="screen-failed-title">启动失败</span>
              <span className="screen-pending-cmd">
                {run?.exitCode != null ? `退出码 ${run.exitCode}` : `cmd /C ${command}`}
              </span>
            </div>
          ) : (
            <div className="screen-off">
              <Tip label="启动" placement="top">
                <button
                  className="screen-power"
                  aria-label="启动"
                  onClick={(event) => {
                    event.stopPropagation();
                    onStart(project.id);
                  }}
                >
                  <Power size={20} />
                </button>
              </Tip>
              <span className="screen-off-text">未开机</span>
            </div>
          )}
        </div>
        <div className="card-chin">
          <span className="card-led" />
        </div>
      </div>

      <div className="card-info">
        <div className="card-title-row">
          <div className="tile" style={{ background: meta.color }}>
            {meta.mark}
          </div>
          <h3 title={project.name}>{projectLabel(project)}</h3>
          <StatusIcon status={status} exitCode={run?.exitCode} />
          <div className="card-drag" onClick={(event) => event.stopPropagation()}>
            {dragHandle}
          </div>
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
              <Copy size={12} />
            </button>
          </Tip>
        </div>

        <div className="card-actions" onClick={(e) => e.stopPropagation()}>
          {project.scripts.length > 0 ? (
            <select
              className="card-script-select"
              value=""
              disabled={busy}
              aria-label="启动脚本"
              onChange={(event) => {
                const target = project.scripts.find((item) => item.name === event.target.value);
                if (target) onRunScript(project.id, target.command, target.port);
              }}
            >
              <option value="" disabled>
                启动脚本
              </option>
              {project.scripts.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                  {item.port ? ` · :${item.port}` : ""}
                </option>
              ))}
            </select>
          ) : null}

          <div className="card-action-btns">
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
                <span className="card-action-sep" />
                {project.kind === "node" && project.port ? (
                  <Tip label={`打开 ${link}`} placement="bottom">
                    <button className="icon-btn" onClick={() => onOpenLink(project)}>
                      <ExternalLink size={14} />
                    </button>
                  </Tip>
                ) : null}
                {shareUrl && status === "running" && run?.ready ? (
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
              <>
                <span className="card-action-sep" />
                <Tip label="启动" placement="bottom">
                  <button className="icon-btn primary" onClick={() => onStart(project.id)}>
                    <Play size={13} fill="currentColor" />
                  </button>
                </Tip>
              </>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export default memo(ProjectCard);

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

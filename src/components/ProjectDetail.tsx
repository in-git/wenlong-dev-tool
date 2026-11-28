import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Play, RotateCw, Square, X } from "lucide-react";
import { formatTime, kindMeta, STATUS_TEXT } from "../kinds";
import type { LogLine, Project, RunState } from "../types";
import Tip from "./Tip";

interface Props {
  project: Project;
  run?: RunState;
  logs: LogLine[];
  onClose: () => void;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onRunScript: (command: string) => void;
  onOpenLink: () => void;
  onSaveCommand: (command: string) => Promise<void>;
  onReveal: () => void;
  onClearLogs: () => void;
  onCopyLogs: () => void;
  onRemove: () => void;
}

export default function ProjectDetail({
  project,
  run,
  logs,
  onClose,
  onStart,
  onStop,
  onRestart,
  onRunScript,
  onOpenLink,
  onSaveCommand,
  onReveal,
  onClearLogs,
  onCopyLogs,
  onRemove,
}: Props) {
  const meta = kindMeta(project.kind);
  const status = run?.status ?? "stopped";
  const busy = status === "starting" || status === "installing" || status === "stopping";
  const active = status === "running" || status === "starting";

  const [command, setCommand] = useState(project.startCommand);
  const [saving, setSaving] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const termRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCommand(project.startCommand);
  }, [project.id, project.startCommand]);

  useEffect(() => {
    if (autoScroll && termRef.current) {
      termRef.current.scrollTop = termRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const dirty = command.trim() !== project.startCommand.trim() && command.trim().length > 0;

  const save = async () => {
    if (!dirty) return;
    setSaving(true);
    try {
      await onSaveCommand(command.trim());
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside className="drawer" onClick={(e) => e.stopPropagation()}>
      <div className="drawer-head">
        <div className="tile sm" style={{ background: meta.color }}>
          {meta.mark}
        </div>
        <div className="drawer-title">
          <h2 title={project.name}>{project.name}</h2>
          <span className={`status ${status}`}>
            <i className="status-dot" />
            {STATUS_TEXT[status] ?? status}
            {status === "stopped" && run?.exitCode != null ? ` · 退出码 ${run.exitCode}` : ""}
          </span>
        </div>
        <div className="drawer-actions">
          {project.kind === "node" && project.port && active ? (
            <Tip label={`打开 http://localhost:${project.port}`} placement="bottom">
              <button className="icon-btn" onClick={onOpenLink}>
                <ExternalLink size={14} />
              </button>
            </Tip>
          ) : null}
          {active ? (
            <>
              <Tip label="重启" placement="bottom">
                <button className="icon-btn" onClick={onRestart} disabled={busy}>
                  <RotateCw size={14} />
                </button>
              </Tip>
              <Tip label="停止" placement="bottom">
                <button className="icon-btn danger" onClick={onStop} disabled={busy}>
                  <Square size={13} fill="currentColor" />
                </button>
              </Tip>
            </>
          ) : (
            <Tip label="启动" placement="bottom">
              <button className="icon-btn primary" onClick={onStart}>
                <Play size={13} fill="currentColor" />
              </button>
            </Tip>
          )}
        </div>
        <button className="ghost-icon" onClick={onClose} aria-label="关闭">
          <X size={15} />
        </button>
      </div>

      <div className="drawer-scroll">
        <div className="info-grid">
          <div>
            <label>类型</label>
            <span>{meta.label}</span>
          </div>
          <div>
            <label>框架</label>
            <span>{project.framework ?? "—"}</span>
          </div>
          <div>
            <label>版本</label>
            <span>{project.version ?? "—"}</span>
          </div>
          <div>
            <label>端口</label>
            <span>{project.port ?? "—"}</span>
          </div>
          <div className="wide">
            <label>路径</label>
            <span className="path-text" title={project.path}>
              {project.path}
            </span>
            <button className="link" onClick={onReveal}>
              打开目录 <ExternalLink size={11} />
            </button>
          </div>
          {project.description ? (
            <div className="wide">
              <label>描述</label>
              <span className="desc-text">{project.description}</span>
            </div>
          ) : null}
        </div>

        <div className="section-title">启动命令</div>
        <div className="command-row">
          <input
            className="input mono"
            value={command}
            spellCheck={false}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
            }}
            placeholder="输入启动命令"
          />
          <button className="btn btn-secondary" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? "保存中" : "保存"}
          </button>
        </div>

        {project.scripts.length > 0 ? (
          <>
            <div className="section-title">启动脚本</div>
            <select
              className="script-select"
              value=""
              onChange={(event) => {
                const script = project.scripts.find((item) => item.name === event.target.value);
                if (script) onRunScript(script.command);
              }}
            >
              <option value="" disabled>
                选择脚本直接启动…
              </option>
              {project.scripts.map((script) => (
                <option key={script.name} value={script.name}>
                  {script.name}
                  {script.port ? ` · :${script.port}` : ""}
                </option>
              ))}
            </select>
          </>
        ) : null}

        <div className="section-title row">
          <span>运行输出</span>
          <span className="section-tools">
            <Tip label="复制日志" placement="top">
              <button className="icon-btn sm" onClick={onCopyLogs} aria-label="复制日志">
                <Copy size={12} />
              </button>
            </Tip>
            <button className="link" onClick={onClearLogs}>
              清空
            </button>
            <label className="check">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
              />
              自动滚动
            </label>
          </span>
        </div>

        <div className="terminal" ref={termRef}>
          {logs.length === 0 ? (
            <div className="log-empty">暂无输出，启动项目后显示运行日志</div>
          ) : (
            logs.map((log, i) => (
              <div key={`${log.ts}-${i}`} className={`log-line ${log.stream}`}>
                <span className="log-time">{formatTime(log.ts)}</span>
                <span className="log-text">{log.line}</span>
              </div>
            ))
          )}
        </div>

        <button className="remove-link" onClick={onRemove}>
          从工具箱移除
        </button>
      </div>
    </aside>
  );
}

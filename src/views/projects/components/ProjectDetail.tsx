import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Info, Loader2, Play, Trash2, X } from "lucide-react";
import { formatTime, kindMeta, projectLabel } from "../../../kinds";
import type { LogLine, Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";
import StatusIcon from "../../../components/StatusIcon";
import { useProjectUrl } from "../hooks/useProjectUrl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "../../../components/ui/dialog";

interface Props {
  project: Project;
  run?: RunState;
  logs: LogLine[];
  onClose: () => void;
  onStart: () => void;
  onRunScript: (command: string, port: number | null) => void;
  onOpenLink: () => void;
  onReveal: () => void;
  onClearLogs: () => void;
  onCopyLogs: () => void;
  onCleanModules: () => Promise<void>;
  onSetAlias: (alias: string | null) => Promise<void>;
  onRemove: () => void;
}

export default function ProjectDetail({
  project,
  run,
  logs,
  onClose,
  onStart,
  onRunScript,
  onOpenLink,
  onReveal,
  onClearLogs,
  onCopyLogs,
  onCleanModules,
  onSetAlias,
  onRemove,
}: Props) {
  const meta = kindMeta(project.kind);
  const status = run?.status ?? "stopped";
  const active = status === "running" || status === "starting";
  const link = useProjectUrl(project.port);
  const command = run?.command || project.startCommand;

  const [script, setScript] = useState("");
  const [infoOpen, setInfoOpen] = useState(false);
  const [cleanOpen, setCleanOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [aliasDraft, setAliasDraft] = useState(project.alias ?? "");
  const termRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAliasDraft(project.alias ?? "");
  }, [project.id, project.alias]);

  useEffect(() => {
    const el = termRef.current;
    if (!el || logs.length === 0 || !autoScroll) return;
    el.scrollTop = el.scrollHeight;
  }, [logs, autoScroll]);

  const commitAlias = () => {
    const trimmed = aliasDraft.trim();
    if (trimmed === (project.alias ?? "")) return;
    void onSetAlias(trimmed || null);
  };

  const confirmClean = async () => {
    setCleaning(true);
    try {
      await onCleanModules();
      setCleanOpen(false);
    } catch {
      // 错误提示由上层统一处理
    } finally {
      setCleaning(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayClassName="project-overlay"
        className="project-modal"
      >
        <DialogDescription className="sr-only">项目运行控制台</DialogDescription>

        <header className="pm-head">
          <div className="tile sm" style={{ background: meta.color }}>
            {meta.mark}
          </div>
          <DialogTitle className="pm-title" title={project.name}>
            {projectLabel(project)}
          </DialogTitle>
          <StatusIcon status={status} exitCode={run?.exitCode} placement="bottom" />
          <div className="pm-meta">
            <span className="meta-chip">{meta.label}</span>
            {project.framework ? <span className="meta-chip">{project.framework}</span> : null}
            {project.port ? <span className="meta-chip accent">:{project.port}</span> : null}
            {project.version ? <span className="meta-chip">v{project.version}</span> : null}
          </div>
          <div className="pm-actions">
            <Tip label="项目信息" placement="bottom">
              <button
                className={`icon-btn${infoOpen ? " is-active" : ""}`}
                onClick={() => setInfoOpen((open) => !open)}
                aria-label="项目信息"
              >
                <Info size={14} />
              </button>
            </Tip>
            {project.kind === "node" ? (
              <Tip label={active ? "请先停止项目" : "删除 node_modules"} placement="bottom">
                <button
                  className="icon-btn danger"
                  disabled={active}
                  onClick={() => setCleanOpen(true)}
                  aria-label="删除 node_modules"
                >
                  <Trash2 size={14} />
                </button>
              </Tip>
            ) : null}
            {project.kind === "node" && project.port && active ? (
              <Tip label={`打开 ${link}`} placement="bottom">
                <button className="icon-btn" onClick={onOpenLink}>
                  <ExternalLink size={14} />
                </button>
              </Tip>
            ) : null}
            {active ? null : (
              <Tip label="启动" placement="bottom">
                <button className="icon-btn primary" onClick={onStart}>
                  <Play size={13} fill="currentColor" />
                </button>
              </Tip>
            )}
            <button className="ghost-icon" onClick={onClose} aria-label="关闭">
              <X size={15} />
            </button>
          </div>
        </header>

        <div className="pm-body">
          <section className="pm-console">
            <div className="pm-console-bar">
              <span className="pm-console-title">运行输出</span>
              <span className="pm-console-cmd" title={`cmd /C ${command}`}>
                cmd /C {command}
              </span>
              <span className="pm-console-tools">
                <Tip label="复制日志" placement="bottom">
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
          </section>

          {infoOpen ? (
            <aside className="pm-side">
              <div className="info-grid">
              <div className="wide">
                <label>自定义名称</label>
                <input
                  className="alias-input"
                  value={aliasDraft}
                  placeholder={project.name}
                  onChange={(event) => setAliasDraft(event.target.value)}
                  onBlur={commitAlias}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") {
                      setAliasDraft(project.alias ?? "");
                      event.currentTarget.blur();
                    }
                  }}
                />
              </div>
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
                <label>运行次数</label>
                <span>{project.runCount}</span>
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

            {project.scripts.length > 0 ? (
              <>
                <div className="section-title">启动脚本</div>
                <div className="script-row">
                  <select
                    className="script-select"
                    value={script}
                    onChange={(event) => setScript(event.target.value)}
                  >
                    <option value="" disabled>
                      选择脚本直接启动…
                    </option>
                    {project.scripts.map((item) => (
                      <option key={item.name} value={item.name}>
                        {item.name}
                        {item.port ? ` · :${item.port}` : ""}
                      </option>
                    ))}
                  </select>
                  <Tip label="启动" placement="bottom">
                    <button
                      className="icon-btn primary"
                      disabled={!script}
                      aria-label="启动脚本"
                      onClick={() => {
                        const target = project.scripts.find((item) => item.name === script);
                        if (target) onRunScript(target.command, target.port);
                      }}
                    >
                      <Play size={13} fill="currentColor" />
                    </button>
                  </Tip>
                </div>
              </>
            ) : null}

              <button className="remove-link" onClick={onRemove}>
                从工具箱移除
              </button>
            </aside>
          ) : null}
        </div>

        <Dialog
          open={cleanOpen}
          onOpenChange={(open) => {
            if (!open && !cleaning) setCleanOpen(false);
          }}
        >
          <DialogContent>
            <DialogTitle>删除 node_modules</DialogTitle>
            <DialogDescription className="modal-text">
              确定删除「{projectLabel(project)}」的 node_modules 目录吗？该操作不可撤销，删除后需重新安装依赖才能启动项目。
            </DialogDescription>
            <DialogFooter>
              <button
                className="btn btn-secondary"
                disabled={cleaning}
                onClick={() => setCleanOpen(false)}
              >
                取消
              </button>
              <button className="btn btn-danger" disabled={cleaning} onClick={() => void confirmClean()}>
                {cleaning ? <Loader2 size={13} className="spin" /> : null}
                {cleaning ? "删除中…" : "删除"}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

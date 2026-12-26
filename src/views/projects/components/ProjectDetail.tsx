import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Loader2, Play, Trash2, X } from "lucide-react";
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

  const [script, setScript] = useState("");
  const [cleanOpen, setCleanOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [aliasDraft, setAliasDraft] = useState(project.alias ?? "");
  const termRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAliasDraft(project.alias ?? "");
  }, [project.id, project.alias]);

  useEffect(() => {
    if (autoScroll && termRef.current) {
      termRef.current.scrollTop = termRef.current.scrollHeight;
    }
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
    <aside className="drawer" onClick={(e) => e.stopPropagation()}>
      <div className="drawer-head">
        <div className="tile sm" style={{ background: meta.color }}>
          {meta.mark}
        </div>
        <div className="drawer-title">
          <h2 title={project.name}>{projectLabel(project)}</h2>
          <StatusIcon status={status} exitCode={run?.exitCode} placement="bottom" />
        </div>
        <div className="drawer-actions">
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
        </div>
        <button className="ghost-icon" onClick={onClose} aria-label="关闭">
          <X size={15} />
        </button>
      </div>

      <div className="drawer-scroll">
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
    </aside>
  );
}

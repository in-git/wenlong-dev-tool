import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Play, X } from "lucide-react";
import { formatTime, kindMeta, projectLabel } from "../../../kinds";
import type { LogLine, Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";
import StatusIcon from "../../../components/StatusIcon";

interface Props {
  project: Project;
  run?: RunState;
  logs: LogLine[];
  onClose: () => void;
  onStart: () => void;
  onSaveAlias: (alias: string | null) => Promise<void>;
  onRunScript: (command: string) => void;
  onOpenLink: () => void;
  onRunCommand: (command: string) => Promise<void>;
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
  onSaveAlias,
  onRunScript,
  onOpenLink,
  onRunCommand,
  onReveal,
  onClearLogs,
  onCopyLogs,
  onRemove,
}: Props) {
  const meta = kindMeta(project.kind);
  const status = run?.status ?? "stopped";
  const active = status === "running" || status === "starting";

  const [command, setCommand] = useState(project.startCommand);
  const [aliasValue, setAliasValue] = useState(project.alias ?? "");
  const [aliasSaving, setAliasSaving] = useState(false);
  const [script, setScript] = useState("");
  const [pending, setPending] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const termRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCommand(project.startCommand);
  }, [project.id, project.startCommand]);

  useEffect(() => {
    setAliasValue(project.alias ?? "");
  }, [project.id, project.alias]);

  const submitAlias = async () => {
    const next = aliasValue.trim();
    if (next === (project.alias ?? "")) return;
    setAliasSaving(true);
    try {
      await onSaveAlias(next || null);
    } finally {
      setAliasSaving(false);
    }
  };

  useEffect(() => {
    if (autoScroll && termRef.current) {
      termRef.current.scrollTop = termRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const submit = async () => {
    const value = command.trim();
    if (!value) return;
    setPending(true);
    try {
      await onRunCommand(value);
    } finally {
      setPending(false);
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
          {project.kind === "node" && project.port && active ? (
            <Tip label={`打开 http://localhost:${project.port}`} placement="bottom">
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
          {project.alias ? (
            <div>
              <label>原名称</label>
              <span title={project.name}>{project.name}</span>
            </div>
          ) : null}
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

        <div className="section-title row">
          <span>项目别名</span>
          {project.alias ? (
            <button
              className="link"
              onClick={() => {
                setAliasValue("");
                void onSaveAlias(null);
              }}
            >
              清除
            </button>
          ) : null}
        </div>
        <div className="command-row">
          <input
            className="input"
            value={aliasValue}
            placeholder="留空则显示原项目名"
            onChange={(event) => setAliasValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submitAlias();
            }}
          />
          <button
            className="btn btn-primary"
            disabled={aliasSaving || aliasValue.trim() === (project.alias ?? "")}
            onClick={() => void submitAlias()}
          >
            保存
          </button>
        </div>

        <div className="section-title">启动命令</div>
        <div className="command-row">
          <input
            className="input mono"
            value={command}
            spellCheck={false}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
            placeholder="输入启动命令"
          />
          <button
            className="btn btn-primary"
            disabled={!command.trim() || pending}
            onClick={() => void submit()}
          >
            {pending ? "运行中" : "运行"}
          </button>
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
                    if (target) onRunScript(target.command);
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
    </aside>
  );
}

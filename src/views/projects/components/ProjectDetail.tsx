import { useEffect, useRef, useState, type UIEvent } from "react";
import { Copy, ExternalLink, Info, Loader2, Play, Trash2, X } from "lucide-react";
import { formatTime, kindMeta, projectLabel } from "../../../kinds";
import type { LogLine, Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";
import StatusIcon from "../../../components/StatusIcon";
import { useProjectUrl } from "../hooks/useProjectUrl";
import { useLogScroll } from "../hooks/useLogScroll";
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
  onLoadMoreLogs: () => Promise<number>;
  onCleanModules: () => Promise<void>;
  onSetAlias: (alias: string | null) => Promise<void>;
  onRemove: () => void;
}

const iconBtn =
  "grid size-7 place-items-center rounded-[7px] bg-transparent text-ink-2 transition-[background,color,filter] duration-[120ms] hover:bg-hover hover:text-ink disabled:opacity-60";
const btnBase =
  "inline-flex h-7 items-center justify-center gap-[6px] whitespace-nowrap rounded-[7px] border border-transparent px-[13px] text-[12.5px] font-medium transition-[background,filter,box-shadow] duration-[120ms] disabled:opacity-45";
const infoGrid =
  "grid grid-cols-3 gap-x-3 gap-y-[10px] [&>div]:flex [&>div]:min-w-0 [&>div]:flex-col [&>div]:gap-[2px] [&>div.wide]:col-span-full [&>label]:text-[10.5px] [&>label]:text-ink-3 [&>span]:text-[12px] [&>span]:text-ink";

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
  onLoadMoreLogs,
  onCleanModules,
  onSetAlias,
  onRemove,
}: Props) {
  const meta = kindMeta(project.kind);
  const status = run?.status ?? "stopped";
  const active = status === "running" || status === "starting";
  const link = useProjectUrl(project.port, project.basePath);
  const command = run?.command || project.startCommand;

  const [script, setScript] = useState("");
  const [infoOpen, setInfoOpen] = useState(false);
  const [cleanOpen, setCleanOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [aliasDraft, setAliasDraft] = useState(project.alias ?? "");
  const { ref: termRef, onScroll } = useLogScroll(logs, autoScroll, onLoadMoreLogs);
  const [viewport, setViewport] = useState({ top: 0, height: 400 });
  const lastScrollSync = useRef(0);

  useEffect(() => {
    const el = termRef.current;
    if (el) setViewport({ top: el.scrollTop, height: el.clientHeight || 400 });
  }, [termRef]);

  useEffect(() => {
    setAliasDraft(project.alias ?? "");
  }, [project.id, project.alias]);

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    onScroll();
    const el = event.currentTarget;
    const now = performance.now();
    if (now - lastScrollSync.current < 50) return;
    lastScrollSync.current = now;
    setViewport((prev) =>
      Math.abs(prev.top - el.scrollTop) < LINE_H && prev.height === el.clientHeight
        ? prev
        : { top: el.scrollTop, height: el.clientHeight || 400 },
    );
  };

  const start = Math.max(0, Math.floor(viewport.top / LINE_H) - OVERSCAN);
  const end = Math.min(
    logs.length,
    Math.ceil((viewport.top + viewport.height) / LINE_H) + OVERSCAN,
  );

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
        overlayClassName="!top-[38px] !bg-[rgba(10,10,12,0.42)]"
        className="!left-0 !top-[38px] !flex !h-[calc(100vh-38px)] !w-screen !max-h-none !animate-modal-in !flex-col !translate-x-0 !translate-y-0 !overflow-hidden !rounded-none !border-0 !bg-canvas !p-0 !shadow-none"
      >
        <DialogDescription className="sr-only">项目运行控制台</DialogDescription>

        <header className="flex h-[54px] shrink-0 items-center gap-[10px] border-b border-line bg-surface px-4">
          <div
            className="grid size-[34px] shrink-0 place-items-center rounded-[9px] text-[11.5px] font-bold tracking-[-0.02em] text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.28)]"
            style={{ background: meta.color }}
          >
            {meta.mark}
          </div>
          <DialogTitle
            className="m-0 min-w-0 shrink truncate text-[15px] font-semibold tracking-[-0.01em] text-ink"
            title={project.name}
          >
            {projectLabel(project)}
          </DialogTitle>
          <StatusIcon status={status} exitCode={run?.exitCode} placement="bottom" />
          <div className="flex min-w-0 items-center gap-1 overflow-hidden">
            <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-[8px] bg-pill px-2 text-[12px] font-medium text-ink-2">
              {meta.label}
            </span>
            {project.framework ? (
              <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-[8px] bg-pill px-2 text-[12px] font-medium text-ink-2">
                {project.framework}
              </span>
            ) : null}
            {project.port ? (
              <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-[8px] bg-accent-soft px-2 font-mono text-[12px] font-medium text-accent">
                :{project.port}
              </span>
            ) : null}
            {project.version ? (
              <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-[8px] bg-pill px-2 text-[12px] font-medium text-ink-2">
                v{project.version}
              </span>
            ) : null}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Tip label="项目信息" placement="bottom">
              <button
                className={`${iconBtn} ${
                  infoOpen ? "bg-accent-soft text-accent" : ""
                }`}
                onClick={() => setInfoOpen((open) => !open)}
                aria-label="项目信息"
              >
                <Info size={14} />
              </button>
            </Tip>
            {project.kind === "node" ? (
              <Tip label={active ? "请先停止项目" : "删除 node_modules"} placement="bottom">
                <button
                  className={`${iconBtn} text-red hover:bg-[rgba(255,59,48,0.12)] hover:text-red`}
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
                <button className={iconBtn} onClick={onOpenLink}>
                  <ExternalLink size={14} />
                </button>
              </Tip>
            ) : null}
            {active ? null : (
              <Tip label="启动" placement="bottom">
                <button
                  className={`${iconBtn} bg-accent text-white hover:bg-accent hover:brightness-107`}
                  onClick={onStart}
                >
                  <Play size={13} fill="currentColor" />
                </button>
              </Tip>
            )}
            <button
              className="grid size-[26px] place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-2 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
              onClick={onClose}
              aria-label="关闭"
            >
              <X size={15} />
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 gap-3 p-3 max-[900px]:flex-col">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[12px] border border-console-border bg-console">
            <div className="flex h-10 shrink-0 items-center gap-[10px] border-b border-[rgba(255,255,255,0.08)] px-[14px] text-[11.5px] text-[#9e9ea6]">
              <span className="shrink-0 font-semibold text-[#e3e3e6]">运行输出</span>
              <span
                className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#8a909b]"
                title={`cmd /C ${command}`}
              >
                cmd /C {command}
              </span>
              <span className="flex shrink-0 items-center gap-[10px]">
                <Tip label="复制日志" placement="bottom">
                  <button
                    className="grid size-[22px] place-items-center rounded-[5px] bg-transparent text-[#9e9ea6] transition-[background,color] duration-[120ms] hover:bg-[rgba(255,255,255,0.08)] hover:text-[#e3e3e6] disabled:opacity-60"
                    onClick={onCopyLogs}
                    aria-label="复制日志"
                  >
                    <Copy size={12} />
                  </button>
                </Tip>
                <button
                  className="mt-0 inline-flex items-center gap-[3px] self-start border-0 bg-transparent p-0 text-[11.5px] text-[#7cb8ff] hover:underline"
                  onClick={onClearLogs}
                >
                  清空
                </button>
                <label className="inline-flex items-center gap-1 text-[11px] font-normal text-[#9e9ea6] [&>input]:m-0 [&>input]:accent-accent">
                  <input
                    type="checkbox"
                    checked={autoScroll}
                    onChange={(e) => setAutoScroll(e.target.checked)}
                  />
                  自动滚动
                </label>
              </span>
            </div>

            <div
              className="terminal-scroll min-h-0 flex-1 overflow-auto px-[14px] py-2 font-mono text-[12px] leading-[1.55] text-[#e3e3e6] select-text"
              ref={termRef}
              onScroll={handleScroll}
            >
              {logs.length === 0 ? (
                <div className="px-[2px] py-3 text-[#6e6e73]">
                  暂无输出，启动项目后显示运行日志
                </div>
              ) : (
                <div
                  style={{
                    paddingTop: start * LINE_H,
                    paddingBottom: (logs.length - end) * LINE_H,
                  }}
                >
                  {logs.slice(start, end).map((log) => (
                    <div
                      key={log.seq}
                      className={`flex h-[18px] items-center gap-2 ${log.stream}`}
                    >
                      <span className="shrink-0 tabular-nums text-[#5c5c61]">
                        {formatTime(log.ts)}
                      </span>
                      <span
                        className={`truncate whitespace-pre ${
                          log.stream === "stderr" ? "text-[#ff9d97]" : ""
                        }`}
                      >
                        {log.line}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {infoOpen ? (
            <aside className="flex min-h-0 w-[320px] shrink-0 flex-col overflow-y-auto rounded-[12px] border border-line bg-surface p-[14px] max-[900px]:w-auto max-[900px]:max-h-[40%]">
              <div className={`${infoGrid} !gap-x-3 !gap-y-[10px] !border-0 !bg-transparent !p-0`}>
                <div className="wide">
                  <label>自定义名称</label>
                  <input
                    className="h-7 rounded-[6px] border border-line bg-input px-[9px] font-sans text-[12px] text-ink outline-none focus:border-accent focus:shadow-[0_0_0_3px_var(--wl-accent-soft)]"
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
                  <span
                    className="!break-all !font-mono !text-[10.5px] !text-ink-2 select-text"
                    title={project.path}
                  >
                    {project.path}
                  </span>
                  <button
                    className="mt-[3px] inline-flex items-center gap-[3px] self-start border-0 bg-transparent p-0 text-[11.5px] text-accent hover:underline"
                    onClick={onReveal}
                  >
                    打开目录 <ExternalLink size={11} />
                  </button>
                </div>
                {project.description ? (
                  <div className="wide">
                    <label>描述</label>
                    <span className="!text-ink-2 leading-[1.5]">{project.description}</span>
                  </div>
                ) : null}
              </div>

              {project.scripts.length > 0 ? (
                <>
                  <div className="mx-[2px] mb-[7px] mt-4 flex items-center gap-2 text-[11.5px] font-semibold text-ink-2">
                    启动脚本
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      className="h-[30px] min-w-0 flex-1 cursor-pointer rounded-[7px] border border-line bg-surface px-[9px] font-sans text-[12px] text-ink outline-none transition-[border-color,box-shadow] duration-[120ms] hover:border-line-strong focus:border-accent focus:shadow-[0_0_0_3px_var(--wl-accent-soft)]"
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
                        className={`${iconBtn} bg-accent text-white hover:bg-accent hover:brightness-107`}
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

              <button
                className="mx-auto mb-1 mt-auto rounded-[6px] border-0 bg-transparent px-2 py-1 text-[11.5px] text-ink-3 hover:bg-[rgba(255,59,48,0.1)] hover:text-red"
                onClick={onRemove}
              >
                从项目管理器移除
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
            <DialogDescription className="m-0 text-[13px] leading-[1.55] text-ink-2">
              确定删除「{projectLabel(project)}」的 node_modules 目录吗？该操作不可撤销，删除后需重新安装依赖才能启动项目。
            </DialogDescription>
            <DialogFooter>
              <button
                className={`${btnBase} border-line-strong bg-surface text-ink enabled:hover:bg-hover`}
                disabled={cleaning}
                onClick={() => setCleanOpen(false)}
              >
                取消
              </button>
              <button
                className={`${btnBase} bg-[rgba(255,59,48,0.1)] text-red enabled:hover:bg-[rgba(255,59,48,0.16)]`}
                disabled={cleaning}
                onClick={() => void confirmClean()}
              >
                {cleaning ? <Loader2 size={13} className="animate-spin" /> : null}
                {cleaning ? "删除中…" : "删除"}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

const LINE_H = 18;
const OVERSCAN = 20;

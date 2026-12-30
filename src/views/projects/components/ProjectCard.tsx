import { memo, useEffect, useRef, useState } from "react";
import type { DraggableSyntheticListeners } from "@dnd-kit/core";
import {
  ChevronDown,
  Copy,
  FolderOpen,
  Globe,
  Info,
  Loader2,
  Pencil,
  Pin,
  Play,
  QrCode,
  RotateCw,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { formatTime, kindMeta, projectLabel } from "../../../kinds";
import type { LogLine, Project, RunState } from "../../../types";
import Tip from "../../../components/Tip";
import StatusIcon, { STATUS_META } from "../../../components/StatusIcon";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { getLanAddress } from "../../../api";
import { useProjectShareUrl } from "../hooks/useProjectUrl";
import { useLogScroll } from "../hooks/useLogScroll";

interface Props {
  project: Project;
  run?: RunState;
  logs: LogLine[];
  onSelect: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onRestart: (id: string) => void;
  onRemove: (project: Project) => void;
  onOpenLink: (id: string, url?: string) => void;
  onReveal: (project: Project) => void;
  onCopyPath: (project: Project) => void;
  onShowQr: (project: Project) => void;
  onRunScript: (id: string, command: string, port: number | null) => void;
  onPin: (project: Project) => void;
  onEditAlias: (project: Project) => void;
  pinned?: boolean;
  dragListeners?: DraggableSyntheticListeners;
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
  onPin,
  onEditAlias,
  pinned = false,
  dragListeners,
}: Props) {
  const meta = kindMeta(project.kind);
  const status = run?.status ?? "stopped";
  const busy = status === "starting" || status === "installing" || status === "stopping";
  const active = status === "running" || status === "starting";
  const running = status === "running";
  const pending = status === "starting" || status === "installing" || status === "stopping";
  const failed = status === "error";
  const stopped = status === "stopped";
  const shareUrl = useProjectShareUrl(project.port, project.basePath);
  const [lanIp, setLanIp] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const suppressSelectRef = useRef(false);

  useEffect(() => {
    let active = true;
    void getLanAddress().then((ip) => {
      if (active) setLanIp(ip);
    });
    return () => {
      active = false;
    };
  }, []);

  const { ref: consoleRef, onScroll } = useLogScroll(logs, running, NO_LOAD_MORE);
  const command = run?.command || project.startCommand;

  const footBtn =
    "flex size-7 shrink-0 items-center justify-center rounded-[8px] border-0 bg-transparent p-0 text-ink-2 transition-[background,color,filter] duration-[120ms] hover:bg-hover hover:text-ink disabled:opacity-50";
  const copyBtn =
    "grid size-[18px] shrink-0 place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-3 opacity-65 transition-[background,color,opacity] duration-[120ms] hover:bg-pill hover:text-accent hover:opacity-100";

  return (
    <article
      className={`flex flex-col overflow-hidden rounded-[12px] border bg-surface p-0 ${
        active
          ? "border-[rgba(52,199,89,0.32)] shadow-card"
          : stopped
            ? "border-line shadow-none hover:border-line-strong"
            : "border-line shadow-card"
      }`}
      data-status={status}
      onPointerDownCapture={() => {
        if (!infoOpen) return;
        suppressSelectRef.current = true;
        window.setTimeout(() => {
          suppressSelectRef.current = false;
        }, 0);
      }}
      onClick={() => {
        if (suppressSelectRef.current) {
          suppressSelectRef.current = false;
          return;
        }
        onSelect(project.id);
      }}
    >
      <div
        {...dragListeners}
        className="flex min-w-0 select-none items-center gap-2 px-[10px] py-2"
      >
        <div
          className={`grid size-5 shrink-0 place-items-center rounded-[6px] text-[10px] font-bold tracking-[-0.02em] text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.28)] ${
            stopped ? "opacity-75 grayscale" : ""
          }`}
          style={{ background: meta.color }}
        >
          {meta.mark}
        </div>
        <h3
          className={`min-w-0 flex-1 truncate text-[14px] font-semibold tracking-[-0.01em] ${
            stopped ? "text-ink-2" : "text-ink"
          }`}
          title={project.name}
        >
          {projectLabel(project)}
        </h3>
        <Tip label="编辑别名" placement="top">
          <button
            className="grid size-6 shrink-0 place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-3 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
            aria-label="编辑别名"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onEditAlias(project);
            }}
          >
            <Pencil size={13} />
          </button>
        </Tip>
        <Popover open={infoOpen} onOpenChange={setInfoOpen}>
          <PopoverTrigger asChild>
            <button
              className="grid size-6 shrink-0 place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-3 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink"
              aria-label="项目信息"
              onClick={(e) => e.stopPropagation()}
            >
              <Info size={15} />
            </button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end">
            <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
              <span
                className="grid size-5 shrink-0 place-items-center rounded-[5px] text-[10px] font-bold text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.28)]"
                style={{ background: meta.color }}
              >
                {meta.mark}
              </span>
              <span className="min-w-0 truncate">{projectLabel(project)}</span>
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px] [&>span:nth-child(odd)]:text-ink-3">
              <span>类型</span>
              <span>{meta.label}</span>
              {project.framework ? (
                <>
                  <span>框架</span>
                  <span>{project.framework}</span>
                </>
              ) : null}
              {project.port ? (
                <>
                  <span>端口</span>
                  <span className="font-mono text-accent">:{project.port}</span>
                </>
              ) : null}
              {project.version ? (
                <>
                  <span>版本</span>
                  <span>v{project.version}</span>
                </>
              ) : null}
              {project.scripts.length > 0 ? (
                <>
                  <span>脚本</span>
                  <span>{project.scripts.length} 个</span>
                </>
              ) : null}
            </div>
            <div className="mt-2 flex items-start gap-1 border-t border-line pt-2 [&>span]:min-w-0 [&>span]:flex-1 [&>span]:break-all [&>span]:font-mono [&>span]:text-[11px] [&>span]:text-ink-2 [&>span]:select-text">
              <span>{project.path}</span>
              <Tip label="复制路径" placement="bottom">
                <button
                  className={copyBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopyPath(project);
                  }}
                >
                  <Copy size={11} />
                </button>
              </Tip>
            </div>
          </PopoverContent>
        </Popover>
        <StatusIcon status={status} exitCode={run?.exitCode} />
      </div>

      <div
        className={`mx-2 flex h-[190px] flex-col overflow-hidden rounded-[10px] bg-screen transition-[height] duration-150 group-[.is-sidebar-collapsed]/main:h-[300px] ${
          stopped ? "bg-[linear-gradient(155deg,#1c1e22,#0f1013)]" : ""
        }`}
      >
        {running ? (
          <>
            <div className="flex h-7 shrink-0 items-center gap-2 border-b border-[rgba(255,255,255,0.06)] bg-screen-bar px-3 text-[11.5px] font-medium">
              <span className="size-[6px] shrink-0 rounded-full bg-[#5be38a]" />
              <span className="shrink-0 text-[rgba(255,255,255,0.92)]">
                {STATUS_META[status].label}
              </span>
              <span
                className="min-w-0 flex-1 truncate font-mono text-[11.5px] font-normal text-[rgba(255,255,255,0.55)]"
                title={`cmd /C ${command}`}
              >
                cmd /C {command}
              </span>
              <Duration startedAt={run?.startedAt} active={running} />
            </div>
            <div
              className="terminal-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-2 font-mono text-[11.5px] leading-[18px] text-[#e7e9ed] select-text [scrollbar-color:rgba(255,255,255,0.22)_transparent] [scrollbar-width:thin]"
              ref={consoleRef}
              onScroll={onScroll}
            >
              {logs.slice(-CARD_LOG_LINES).map((log) => (
                <div key={log.seq} className={`flex gap-2 ${log.stream}`}>
                  <span className="shrink-0 text-[#5c6470]">{formatTime(log.ts)}</span>
                  <span
                    className={`min-w-0 truncate ${
                      log.stream === "stderr" ? "text-[#ff9d97]" : ""
                    }`}
                  >
                    {log.line}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : pending ? (
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 px-4 text-[#ffc069]">
            <Loader2 size={22} className="animate-spin" />
            <span className="text-[13px] font-medium text-[#e7e9ed]">
              {STATUS_META[status].label}…
            </span>
            <span className="max-w-full truncate font-mono text-[11.5px] text-[#8a909b]">
              cmd /C {command}
            </span>
          </div>
        ) : failed ? (
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 px-4 text-[#ff6b61]">
            <TriangleAlert size={22} />
            <span className="text-[13px] font-medium text-[#e7e9ed]">启动失败</span>
            <span className="max-w-full truncate font-mono text-[11.5px] text-[#8a909b]">
              {run?.exitCode != null ? `退出码 ${run.exitCode}` : `cmd /C ${command}`}
            </span>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 px-4">
            <Tip label="启动" placement="top">
              <button
                className="grid size-[52px] place-items-center rounded-full border border-[rgba(255,255,255,0.18)] bg-[rgba(255,255,255,0.08)] pl-[3px] text-[rgba(255,255,255,0.82)] transition-all duration-150 hover:scale-[1.06] hover:border-transparent hover:bg-accent hover:text-white hover:shadow-[0_6px_20px_rgba(10,132,255,0.38)] active:scale-[0.98]"
                aria-label="启动"
                onClick={(event) => {
                  event.stopPropagation();
                  onStart(project.id);
                }}
              >
                <Play size={20} fill="currentColor" />
              </button>
            </Tip>
            <span className="text-[12px] font-medium tracking-[0.04em] text-[rgba(255,255,255,0.45)]">
              未开机
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 px-[10px] pb-[10px] pt-[6px]" onClick={(e) => e.stopPropagation()}>
        {busy ? (
          <button className={footBtn} disabled>
            <Loader2 size={14} className="animate-spin" />
          </button>
        ) : active ? (
          <>
            <Tip label="停止" placement="top">
              <button className={`${footBtn} text-red hover:bg-[rgba(255,59,48,0.12)] hover:text-red`} onClick={() => onStop(project.id)}>
                <Square size={12} fill="currentColor" />
              </button>
            </Tip>
            <Tip label="重启" placement="top">
              <button className={footBtn} onClick={() => onRestart(project.id)}>
                <RotateCw size={14} />
              </button>
            </Tip>
            {project.kind === "node" && project.port ? (
              <div className="flex items-center">
                <Tip label="打开链接" placement="top">
                  <button
                    className={footBtn}
                    aria-label="打开链接"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenLink(project.id);
                    }}
                  >
                    <Globe size={14} />
                  </button>
                </Tip>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="flex h-7 w-[16px] shrink-0 items-center justify-center rounded-[8px] border-0 bg-transparent p-0 text-ink-2 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
                      aria-label="选择打开方式"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ChevronDown size={10} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="bottom" align="start" className="w-[230px]">
                    <DropdownMenuItem
                      onSelect={() =>
                        onOpenLink(
                          project.id,
                          `http://localhost:${project.port}${project.basePath ?? ""}`,
                        )
                      }
                    >
                      <span>本地在线</span>
                      <span className="min-w-0 truncate font-mono text-[11px] text-ink-3">
                        localhost:{project.port}
                        {project.basePath}
                      </span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!lanIp}
                      onSelect={() =>
                        onOpenLink(
                          project.id,
                          `http://${lanIp}:${project.port}${project.basePath ?? ""}`,
                        )
                      }
                    >
                      <span>局域网在线</span>
                      <span className="min-w-0 truncate font-mono text-[11px] text-ink-3">
                        {lanIp ? `${lanIp}:${project.port}${project.basePath ?? ""}` : "不可用"}
                      </span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}
            {shareUrl && status === "running" && run?.ready ? (
              <Tip label="查看链接二维码" placement="top">
                <button className={footBtn} onClick={() => onShowQr(project)}>
                  <QrCode size={14} />
                </button>
              </Tip>
            ) : null}
          </>
        ) : failed ? (
          <Tip label="重新启动" placement="top">
            <button
              className={`${footBtn} bg-accent text-white hover:bg-accent hover:brightness-106`}
              onClick={() => onStart(project.id)}
            >
              <Play size={12} fill="currentColor" />
            </button>
          </Tip>
        ) : null}

        {project.scripts.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="flex h-7 min-w-0 max-w-[150px] cursor-pointer items-center gap-1 rounded-[8px] border border-line bg-surface px-2 font-sans text-[11.5px] text-ink-2 outline-none transition-[border-color,box-shadow] duration-[120ms] hover:border-line-strong focus:border-accent focus:shadow-[0_0_0_3px_var(--wl-accent-soft)] data-[state=open]:border-accent disabled:cursor-default disabled:opacity-50"
                disabled={busy}
                aria-label="启动脚本"
                onClick={(e) => e.stopPropagation()}
              >
                <span className="min-w-0 truncate">启动脚本</span>
                <ChevronDown size={11} className="shrink-0 text-ink-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              side="top"
              className="max-h-[240px] w-[220px] overflow-y-auto"
            >
              {project.scripts.map((item) => (
                <DropdownMenuItem
                  key={item.name}
                  onSelect={() => onRunScript(project.id, item.command, item.port)}
                >
                  <span className="min-w-0 truncate">{item.name}</span>
                  {item.port ? (
                    <span className="shrink-0 font-mono text-[11px] text-ink-3">:{item.port}</span>
                  ) : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        <span className="flex-1" />

        <Tip label={pinned ? "已置顶" : "置顶"} placement="top">
          <button
            className={`${footBtn} ${
              pinned ? "text-accent disabled:opacity-100" : stopped ? "text-ink-3" : ""
            }`}
            disabled={pinned}
            aria-label="置顶"
            onClick={() => onPin(project)}
          >
            <Pin size={14} fill={pinned ? "currentColor" : "none"} />
          </button>
        </Tip>
        <Tip label="打开目录" placement="top">
          <button className={`${footBtn} ${stopped ? "text-ink-3" : ""}`} onClick={() => onReveal(project)}>
            <FolderOpen size={14} />
          </button>
        </Tip>
        <Tip label="删除项目" placement="top">
          <button
            className={`${footBtn} text-red hover:bg-[rgba(255,59,48,0.12)] hover:text-red`}
            onClick={() => onRemove(project)}
          >
            <Trash2 size={13} />
          </button>
        </Tip>
      </div>
    </article>
  );
}

export default memo(ProjectCard);

const CARD_LOG_LINES = 120;
const NO_LOAD_MORE = () => Promise.resolve(0);

const Duration = memo(function Duration({
  startedAt,
  active,
}: {
  startedAt?: number;
  active: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active || !startedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, startedAt]);

  if (!active || !startedAt) return null;
  return (
    <span
      className="shrink-0 font-mono text-[11.5px] tabular-nums text-[#5be38a]"
      title="运行时长"
    >
      {formatDuration(now - startedAt)}
    </span>
  );
});

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

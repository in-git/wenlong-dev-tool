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

const iconBtn =
  "grid size-7 place-items-center rounded-[7px] bg-transparent text-ink-2 transition-[background,color,filter] duration-[120ms] hover:bg-hover hover:text-ink disabled:opacity-60";
const btnBase =
  "inline-flex h-7 items-center justify-center gap-[6px] whitespace-nowrap rounded-[7px] border border-transparent px-[13px] text-[12.5px] font-medium transition-[background,filter,box-shadow] duration-[120ms] disabled:opacity-45";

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
    <aside
      className="fixed bottom-0 right-0 top-[38px] z-25 flex w-[408px] max-w-[92vw] animate-slide-in flex-col border-l border-line bg-surface-elevated shadow-[-24px_0_48px_rgba(0,0,0,0.1)]"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="mx-4 mt-3 flex items-start gap-[10px] rounded-[12px] border border-line bg-surface p-3 shadow-card">
        <div className="grid size-[34px] shrink-0 place-items-center rounded-[9px] bg-accent-soft text-[11.5px] font-bold text-accent">
          <Folder size={17} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <h2 className="m-0 truncate text-[15px] font-semibold tracking-[-0.01em]" title={path}>
            {name}
          </h2>
          <span className="text-[11px] text-ink-2">
            {projects.length} 个项目 · {running} 个运行中
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Tip label="打开目录" placement="bottom">
            <button className={iconBtn} onClick={onReveal}>
              <FolderOpen size={14} />
            </button>
          </Tip>
        </div>
        <button
          className="grid size-[26px] place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-2 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
          onClick={onClose}
          aria-label="关闭"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-[14px]">
        <div className="grid grid-cols-3 gap-x-[14px] gap-y-[10px] rounded-[10px] border border-line bg-surface p-3 [&>div]:flex [&>div]:min-w-0 [&>div]:flex-col [&>div]:gap-[2px] [&>div.wide]:col-span-full [&>label]:text-[10.5px] [&>label]:text-ink-3 [&>span]:text-[12px] [&>span]:text-ink">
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
            <span className="!break-all !font-mono !text-[10.5px] !text-ink-2 select-text" title={path}>
              {path}
            </span>
          </div>
        </div>

        <div className="mx-[2px] mb-[7px] mt-4 flex items-center gap-2 text-[11.5px] font-semibold text-ink-2">
          <span>批量操作</span>
        </div>
        <div className="flex gap-2 [&>button]:flex-1">
          <button
            className={`${btnBase} bg-accent text-white shadow-[0_1px_2px_rgba(0,0,0,0.14)] enabled:hover:brightness-106 enabled:active:brightness-94`}
            disabled={startable === 0}
            onClick={onStartAll}
          >
            <Play size={13} fill="currentColor" />
            一键启动
          </button>
          <button
            className={`${btnBase} border-line-strong bg-surface text-ink enabled:hover:bg-hover`}
            disabled={running === 0}
            onClick={onStopAll}
          >
            <Square size={11} fill="currentColor" />
            一键停止
          </button>
        </div>

        <div className="mx-[2px] mb-[7px] mt-4 flex items-center gap-2 text-[11.5px] font-semibold text-ink-2">
          子项目
        </div>
        <div className="flex flex-col gap-[6px]">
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
              <div
                className="flex items-center gap-2 rounded-[8px] border border-line bg-surface px-[9px] py-[7px]"
                key={project.id}
              >
                <div
                  className="grid size-[26px] shrink-0 place-items-center rounded-[7px] text-[10px] font-bold tracking-[-0.02em] text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.28)]"
                  style={{ background: meta.color }}
                >
                  {meta.mark}
                </div>
                <button
                  className="flex min-w-0 flex-1 flex-col items-start gap-[1px] border-0 bg-transparent p-0 text-left text-ink hover:[&>strong]:text-accent [&>span]:text-[10.5px] [&>span]:text-ink-3 [&>strong]:truncate [&>strong]:text-[12px] [&>strong]:font-semibold"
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
                  <button className={iconBtn} disabled>
                    <Loader2 size={13} className="animate-spin" />
                  </button>
                ) : active ? (
                  <Tip label="停止" placement="bottom">
                    <button
                      className={`${iconBtn} text-red hover:bg-[rgba(255,59,48,0.12)] hover:text-red`}
                      onClick={() => onStopProject(project.id)}
                    >
                      <Square size={12} fill="currentColor" />
                    </button>
                  </Tip>
                ) : (
                  <Tip label="启动" placement="bottom">
                    <button
                      className={`${iconBtn} bg-accent text-white hover:bg-accent hover:brightness-107`}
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

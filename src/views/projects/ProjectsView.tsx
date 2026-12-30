import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type CSSProperties,
} from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  FolderPlus,
  Loader2,
  PanelLeftOpen,
  Play,
  RefreshCw,
  Search,
  Settings,
  Square,
  X,
} from "lucide-react";
import { getProjectUrl, openInExplorer } from "../../api";
import {
  folderName,
  formatTime,
  normalizePath,
  pathUnder,
  projectLabel,
} from "../../kinds";
import type { LogLine, Project, RunState } from "../../types";
import Tip from "../../components/Tip";
import FolderDetail from "./components/FolderDetail";
import ProjectCard from "./components/ProjectCard";
import ProjectDetail from "./components/ProjectDetail";
import ProjectFilters from "./components/ProjectFilters";
import EmptyState from "./components/EmptyState";
import AliasDialog from "./components/AliasDialog";
import QrDialog from "./components/QrDialog";
import ConfirmDialog from "./components/ConfirmDialog";
import SettingsDialog from "./components/SettingsDialog";
import { isActive, useProjects } from "./hooks/useProjects";

let lastToast = { text: "", at: 0 };
const EMPTY_LOGS: LogLine[] = [];

type CardHandlers = Omit<
  ComponentProps<typeof ProjectCard>,
  "project" | "run" | "logs" | "dragListeners" | "pinned"
>;

export default function ProjectsView() {
  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    const now = Date.now();
    if (lastToast.text === text && now - lastToast.at < 800) return;
    lastToast = { text, at: now };
    if (tone === "error") {
      toast.error(text);
    } else {
      toast.success(text);
    }
  }, []);

  const {
    projects,
    roots,
    runs,
    logs,
    loadMoreLogs,
    setLogFocus,
    scanning,
    addPaths,
    rescan,
    start,
    stop,
    restart,
    runScript,
    startMany,
    startAll,
    stopAll,
    reorder,
    reorderRoots,
    remove,
    setAlias,
    removeRootPath,
    clearLogs,
    cleanNodeModules,
  } = useProjects(notify);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("wl-sidebar-collapsed") === "1",
  );

  useEffect(() => {
    localStorage.setItem("wl-sidebar-collapsed", sidebarCollapsed ? "1" : "0");
  }, [sidebarCollapsed]);

  const [statusFilter, setStatusFilter] = useState<"all" | "running" | "stopped">("all");
  const [query, setQuery] = useState("");
  const [aliasTarget, setAliasTarget] = useState<Project | null>(null);
  const [selectedRoot, setSelectedRoot] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<Project | null>(null);
  const [pendingRemoveRoot, setPendingRemoveRoot] = useState<string | null>(null);
  const [qrProject, setQrProject] = useState<Project | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelected(null);
        setSelectedFolder(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDragActive(true);
        } else if (payload.type === "leave") {
          setDragActive(false);
        } else if (payload.type === "drop") {
          setDragActive(false);
          if (payload.paths.length > 0) void addPaths(payload.paths);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [addPaths]);

  const pickFolder = useCallback(async () => {
    const picked = await open({ directory: true, multiple: true, title: "选择项目文件夹" });
    if (Array.isArray(picked)) {
      if (picked.length > 0) await addPaths(picked);
    } else if (typeof picked === "string") {
      await addPaths([picked]);
    }
  }, [addPaths]);

  const performRescan = useCallback(() => {
    if (projects.length === 0) {
      notify("暂无可重新扫描的项目");
      return;
    }
    void rescan();
  }, [projects.length, notify, rescan]);

  const requestRemove = useCallback((project: Project) => {
    setPendingRemove(project);
  }, []);

  const confirmRemove = useCallback(async () => {
    if (!pendingRemove) return;
    try {
      await remove(pendingRemove.id);
      setSelected(null);
      setPendingRemove(null);
      notify("已移除项目");
    } catch (error) {
      notify(String(error), "error");
    }
  }, [pendingRemove, remove, notify]);

  const requestRemoveRoot = useCallback((root: string) => {
    setPendingRemoveRoot(root);
  }, []);

  const confirmRemoveRoot = useCallback(async () => {
    if (!pendingRemoveRoot) return;
    const root = pendingRemoveRoot;
    try {
      const ids = await removeRootPath(root);
      if (selected && ids.includes(selected)) setSelected(null);
      if (selectedFolder === root) setSelectedFolder(null);
      notify(`已移除文件夹「${folderName(root)}」`);
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setPendingRemoveRoot(null);
    }
  }, [pendingRemoveRoot, removeRootPath, notify, selected, selectedFolder]);

  const openLink = useCallback(
    async (id: string, url?: string) => {
      const project = projects.find((item) => item.id === id);
      if (!project?.port) return;
      try {
        await openUrl(url ?? (await getProjectUrl(project.port, project.basePath)));
      } catch (error) {
        notify(String(error), "error");
      }
    },
    [projects, notify],
  );

  const cleanModules = useCallback(
    async (id: string) => {
      try {
        await cleanNodeModules(id);
        notify("已删除 node_modules");
      } catch (error) {
        notify(String(error), "error");
        throw error;
      }
    },
    [cleanNodeModules, notify],
  );

  const copyText = useCallback(
    async (text: string, message: string) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      notify(message);
    },
    [notify],
  );

  const copyPath = useCallback(
    (project: Project) => void copyText(project.path, "路径已复制"),
    [copyText],
  );

  const copyLogs = useCallback(
    (lines: LogLine[]) => {
      if (lines.length === 0) {
        notify("暂无日志可复制");
        return;
      }
      const text = lines.map((line) => `${formatTime(line.ts)} ${line.line}`).join("\n");
      void copyText(text, "日志已复制");
    },
    [copyText, notify],
  );

  const startGroup = useCallback(
    (list: Project[]) => {
      const targets = list.filter((project) => {
        const status = runs[project.id]?.status ?? "stopped";
        return status === "stopped" || status === "error";
      });
      void startMany(targets.map((project) => project.id));
    },
    [runs, startMany],
  );

  const stopGroup = useCallback(
    (list: Project[]) => {
      const targets = list.filter((project) => {
        const status = runs[project.id]?.status ?? "stopped";
        return (
          status === "running" ||
          status === "starting" ||
          status === "installing" ||
          status === "stopping"
        );
      });
      void Promise.all(targets.map((project) => stop(project.id)));
    },
    [runs, stop],
  );

  const activeRoot = roots.includes(selectedRoot) ? selectedRoot : roots[0] ?? null;

  const rootProjects = useMemo(
    () =>
      activeRoot
        ? projects.filter((project) => pathUnder(project.path, activeRoot))
        : [],
    [projects, activeRoot],
  );

  const counts = useMemo(() => {
    const running = projects.filter((project) => isActive(runs[project.id])).length;
    return { running };
  }, [projects, runs]);

  const rootCounts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const root of roots) result[normalizePath(root).toLowerCase()] = 0;
    for (const project of projects) {
      for (const root of roots) {
        if (pathUnder(project.path, root)) {
          result[normalizePath(root).toLowerCase()] += 1;
        }
      }
    }
    return result;
  }, [projects, roots]);

  const isRunning = useCallback(
    (id: string) => {
      const status = runs[id]?.status;
      return (
        status === "running" ||
        status === "starting" ||
        status === "installing" ||
        status === "stopping"
      );
    },
    [runs],
  );

  const visible = useMemo(
    () =>
      rootProjects.filter(
        (project) =>
          (statusFilter === "all"
            ? true
            : statusFilter === "running"
              ? isRunning(project.id)
              : !isRunning(project.id)) && matchesQuery(project, query),
      ),
    [rootProjects, statusFilter, isRunning, query],
  );

  const visibleIds = useMemo(() => visible.map((project) => project.id), [visible]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const oldIndex = visibleIds.indexOf(String(active.id));
      const newIndex = visibleIds.indexOf(String(over.id));
      if (oldIndex < 0 || newIndex < 0) return;
      void reorder(arrayMove(visibleIds, oldIndex, newIndex));
    },
    [visibleIds, reorder],
  );

  const selectedFolderGroup = useMemo(() => {
    if (!selectedFolder) return null;
    const list = projects.filter((project) => pathUnder(project.path, selectedFolder));
    if (list.length === 0) return null;
    return { name: folderName(selectedFolder), path: selectedFolder, projects: list };
  }, [selectedFolder, projects]);

  const selectedProject = projects.find((project) => project.id === selected) ?? null;

  useEffect(() => {
    setLogFocus([
      ...visible.map((project) => project.id),
      ...(selectedProject ? [selectedProject.id] : []),
      ...(selectedFolderGroup?.projects.map((project) => project.id) ?? []),
    ]);
  }, [visible, selectedProject, selectedFolderGroup, setLogFocus]);

  const allStarted =
    projects.length > 0 && projects.every((project) => isActive(runs[project.id]));
  const pinProject = useCallback(
    (project: Project) => {
      if (projects[0]?.id === project.id) return;
      const ids = [
        project.id,
        ...projects.filter((item) => item.id !== project.id).map((item) => item.id),
      ];
      void reorder(ids);
    },
    [projects, reorder],
  );

  const cardHandlers = useMemo<CardHandlers>(
    () => ({
      onSelect: setSelected,
      onStart: (id) => void start(id),
      onStop: (id) => void stop(id),
      onRestart: (id) => void restart(id),
      onRemove: requestRemove,
      onOpenLink: (id, url) => void openLink(id, url),
      onReveal: (project) => void openInExplorer(project.path),
      onCopyPath: copyPath,
      onShowQr: (project) => setQrProject(project),
      onRunScript: (id, command, port) => void runScript(id, command, port),
      onPin: pinProject,
      onEditAlias: setAliasTarget,
    }),
    [start, stop, restart, requestRemove, openLink, copyPath, runScript, pinProject],
  );

  return (
    <>
      {!sidebarCollapsed ? (
        <ProjectFilters
          roots={roots}
          rootCounts={rootCounts}
          selectedRoot={activeRoot}
          onSelectRoot={setSelectedRoot}
          onOpenRoot={setSelectedFolder}
          onRemoveRoot={requestRemoveRoot}
          onAddFolder={() => void pickFolder()}
          onReorderRoots={(nextRoots) => void reorderRoots(nextRoots)}
          onCollapse={() => setSidebarCollapsed(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : null}

      <main
        className={`group/main flex min-w-0 flex-1 flex-col bg-list ${
          sidebarCollapsed ? "is-sidebar-collapsed" : ""
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-6 pb-3 pt-4">
          <div className="flex items-center gap-3">
            {sidebarCollapsed ? (
              <Tip label="展开侧边栏" placement="bottom">
                <button
                  className="inline-flex size-7 items-center justify-center rounded-[7px] border border-line-strong bg-surface text-ink transition-[background,filter] duration-[120ms] enabled:hover:bg-hover disabled:opacity-45"
                  onClick={() => setSidebarCollapsed(false)}
                  aria-label="展开侧边栏"
                >
                  <PanelLeftOpen size={14} />
                </button>
              </Tip>
            ) : null}
            <div className="flex items-center gap-[2px] rounded-[8px] bg-pill p-[2px]">
              {(
                [
                  ["all", "全部"],
                  ["running", "运行中"],
                  ["stopped", "未启动"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={`h-6 whitespace-nowrap rounded-[6px] border-0 px-[10px] text-[11.5px] font-semibold transition-[background,color,box-shadow] duration-[120ms] ${
                    statusFilter === key
                      ? "bg-accent text-white shadow-[0_1px_3px_rgba(0,122,255,0.4)]"
                      : "bg-transparent text-ink-2 hover:text-ink"
                  }`}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-[6px]">
            <div className="flex h-7 w-[170px] items-center gap-1 rounded-[7px] border border-line-strong bg-surface px-2 focus-within:border-accent">
              <Search size={13} className="shrink-0 text-ink-3" />
              <input
                className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-[12px] text-ink outline-none placeholder:text-ink-3"
                value={query}
                placeholder="搜索项目"
                aria-label="搜索项目"
                onChange={(event) => setQuery(event.target.value)}
              />
              {query ? (
                <button
                  className="grid size-4 shrink-0 place-items-center rounded-[4px] border-0 bg-transparent p-0 text-ink-3 hover:text-ink"
                  onClick={() => setQuery("")}
                  aria-label="清空搜索"
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>
            {!allStarted ? (
              <Tip label="一键启动" placement="bottom">
                <button
                  className="inline-flex size-7 items-center justify-center rounded-[7px] border border-line-strong bg-surface text-ink transition-[background,filter] duration-[120ms] enabled:hover:bg-hover disabled:opacity-45"
                  onClick={() => void startAll()}
                  disabled={projects.length === 0}
                  aria-label="一键启动"
                >
                  <Play size={13} fill="currentColor" />
                </button>
              </Tip>
            ) : null}
            <Tip label="一键结束" placement="bottom">
              <button
                className="inline-flex size-7 items-center justify-center rounded-[7px] border border-line-strong bg-surface text-ink transition-[background,filter] duration-[120ms] enabled:hover:bg-hover disabled:opacity-45"
                onClick={() => void stopAll()}
                disabled={counts.running === 0}
                aria-label="一键结束"
              >
                <Square size={11} fill="currentColor" />
              </button>
            </Tip>
            <Tip label="重新扫描" placement="bottom">
              <button
                className="inline-flex size-7 items-center justify-center rounded-[7px] border border-line-strong bg-surface text-ink transition-[background,filter] duration-[120ms] enabled:hover:bg-hover disabled:opacity-45"
                onClick={performRescan}
                disabled={projects.length === 0}
                aria-label="重新扫描"
              >
                <RefreshCw size={13} />
              </button>
            </Tip>
            <Tip label="添加文件夹" placement="bottom">
              <button
                className="inline-flex size-7 items-center justify-center rounded-[7px] border border-transparent bg-accent text-white shadow-[0_1px_2px_rgba(0,0,0,0.14)] transition-[background,filter] duration-[120ms] enabled:hover:brightness-106 enabled:active:brightness-94 disabled:opacity-45"
                onClick={() => void pickFolder()}
                aria-label="添加文件夹"
              >
                <FolderPlus size={15} />
              </button>
            </Tip>
          </div>
        </div>

        <section className="flex-1 overflow-y-auto px-6 pb-7 pt-[2px]">
          {projects.length === 0 ? (
            <EmptyState onPick={() => void pickFolder()} />
          ) : visible.length === 0 ? (
            <div className="py-20 text-center text-[13px] text-ink-3">暂无项目</div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext items={visibleIds} strategy={verticalListSortingStrategy}>
                <div className="grid grid-cols-2 items-start gap-[10px] max-[820px]:grid-cols-1">
                  {visible.map((project) => (
                    <SortableItem
                      key={project.id}
                      id={project.id}
                      project={project}
                      run={runs[project.id]}
                      logs={logs[project.id] ?? EMPTY_LOGS}
                      pinned={projects[0]?.id === project.id}
                      handlers={cardHandlers}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </section>

        {sidebarCollapsed ? (
          <div className="fixed bottom-3 left-3 z-10">
            <Tip label="设置" placement="right">
              <button
                className="inline-flex size-7 items-center justify-center rounded-[7px] border border-line-strong bg-surface text-ink-2 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
                onClick={() => setSettingsOpen(true)}
                aria-label="设置"
              >
                <Settings size={14} />
              </button>
            </Tip>
          </div>
        ) : null}
      </main>

      {selectedFolderGroup ? (
        <div
          className="fixed inset-x-0 bottom-0 top-[38px] z-[24]"
          onClick={() => setSelectedFolder(null)}
        />
      ) : null}

      {selectedProject ? (
        <ProjectDetail
          key={selectedProject.id}
          project={selectedProject}
          run={runs[selectedProject.id]}
          logs={logs[selectedProject.id] ?? EMPTY_LOGS}
          onClose={() => setSelected(null)}
          onStart={() => void start(selectedProject.id)}
          onRunScript={(command, port) => void runScript(selectedProject.id, command, port)}
          onOpenLink={() => void openLink(selectedProject.id)}
          onReveal={() => void openInExplorer(selectedProject.path)}
          onClearLogs={() => clearLogs(selectedProject.id)}
          onCopyLogs={() => copyLogs(logs[selectedProject.id] ?? [])}
          onLoadMoreLogs={() => loadMoreLogs(selectedProject.id)}
          onCleanModules={() => cleanModules(selectedProject.id)}
          onSetAlias={(alias) => setAlias(selectedProject.id, alias)}
          onRemove={() => requestRemove(selectedProject)}
        />
      ) : null}

      {selectedFolderGroup ? (
        <FolderDetail
          key={selectedFolderGroup.path}
          name={selectedFolderGroup.name}
          path={selectedFolderGroup.path}
          projects={selectedFolderGroup.projects}
          runs={runs}
          onClose={() => setSelectedFolder(null)}
          onOpenProject={(id) => {
            setSelectedFolder(null);
            setSelected(id);
          }}
          onStartAll={() => startGroup(selectedFolderGroup.projects)}
          onStopAll={() => stopGroup(selectedFolderGroup.projects)}
          onStartProject={(id) => void start(id)}
          onStopProject={(id) => void stop(id)}
          onReveal={() => void openInExplorer(selectedFolderGroup.path)}
        />
      ) : null}

      <AliasDialog
        project={aliasTarget}
        onClose={() => setAliasTarget(null)}
        onSave={(project, alias) =>
          void setAlias(project.id, alias).catch((error) => notify(String(error), "error"))
        }
      />

      <QrDialog project={qrProject} onClose={() => setQrProject(null)} />

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        notify={notify}
      />

      <ConfirmDialog
        open={pendingRemove !== null}
        title="删除项目"
        message={`确定从项目管理器移除「${pendingRemove ? projectLabel(pendingRemove) : ""}」吗？若项目正在运行会先终止进程，项目文件不会被删除。`}
        onClose={() => setPendingRemove(null)}
        onConfirm={() => void confirmRemove()}
      />

      <ConfirmDialog
        open={pendingRemoveRoot !== null}
        title="删除文件夹"
        message={`确定从项目管理器移除文件夹「${pendingRemoveRoot ? folderName(pendingRemoveRoot) : ""}」及其 ${
          pendingRemoveRoot ? rootCounts[normalizePath(pendingRemoveRoot).toLowerCase()] ?? 0 : 0
        } 个项目吗？运行中的项目会先终止进程，项目文件不会被删除。`}
        onClose={() => setPendingRemoveRoot(null)}
        onConfirm={() => void confirmRemoveRoot()}
      />

      {dragActive ? (
        <div className="pointer-events-none fixed inset-[10px] z-50 animate-fade-in rounded-[10px] border-2 border-dashed border-accent bg-accent-soft" />
      ) : null}

      {scanning ? (
        <div className="fixed inset-0 z-[55] grid place-items-center bg-[rgba(10,10,12,0.14)] backdrop-blur-[2px]">
          <div className="flex items-center gap-[10px] rounded-[12px] border border-line bg-surface px-[18px] py-[13px] text-[12.5px] text-ink shadow-lift [&>svg]:text-accent">
            <Loader2 size={18} className="animate-spin" />
            <span>正在扫描项目…</span>
          </div>
        </div>
      ) : null}
    </>
  );
}

const SortableItem = memo(function SortableItem({
  id,
  project,
  run,
  logs,
  pinned,
  handlers,
}: {
  id: string;
  project: Project;
  run?: RunState;
  logs: LogLine[];
  pinned: boolean;
  handlers: CardHandlers;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : undefined,
  };

  return (
    <div ref={setNodeRef} className="min-w-0" style={style}>
      <ProjectCard
        project={project}
        run={run}
        logs={logs}
        pinned={pinned}
        dragListeners={listeners}
        {...handlers}
      />
    </div>
  );
});

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0;
  for (const char of haystack) {
    if (char === needle[index]) index += 1;
    if (index === needle.length) return true;
  }
  return false;
}

function matchesQuery(project: Project, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [
    project.name,
    project.alias ?? "",
    project.path,
    project.kind,
    project.framework ?? "",
    project.description ?? "",
    project.port ? String(project.port) : "",
  ]
    .join(" ")
    .toLowerCase();
  return tokens.every(
    (token) =>
      haystack.includes(token) || (token.length > 1 && isSubsequence(token, haystack)),
  );
}

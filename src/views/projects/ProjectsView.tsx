import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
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
import { ChevronRight, FolderPlus, GripVertical, Loader2, Play, RefreshCw, Square } from "lucide-react";
import { getProjectUrl, openInExplorer } from "../../api";
import { CATEGORY_META, formatTime, matchCategory, projectLabel, type CategoryKey } from "../../kinds";
import type { LogLine, Project } from "../../types";
import Tip from "../../components/Tip";
import FolderCard from "./components/FolderCard";
import FolderDetail from "./components/FolderDetail";
import ProjectCard from "./components/ProjectCard";
import ProjectDetail from "./components/ProjectDetail";
import ProjectFilters, { type Filter } from "./components/ProjectFilters";
import EmptyState from "./components/EmptyState";
import QrDialog from "./components/QrDialog";
import ConfirmDialog from "./components/ConfirmDialog";
import { isActive, useProjects } from "./hooks/useProjects";

let lastToast = { text: "", at: 0 };

interface FolderGroup {
  key: string;
  path: string;
  name: string;
  projects: Project[];
}

type TreeItem = { kind: "folder"; group: FolderGroup } | { kind: "project"; project: Project };

function treeKey(item: TreeItem): string {
  return item.kind === "folder" ? `folder:${item.group.key}` : `project:${item.project.id}`;
}

function parentPath(path: string): string {
  const parts = path.split(/[\\/]/);
  parts.pop();
  return parts.join("\\");
}

function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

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
    runs,
    logs,
    scanning,
    addPath,
    rescan,
    start,
    stop,
    restart,
    runScript,
    startAll,
    stopAll,
    reorder,
    remove,
    clearLogs,
    cleanNodeModules,
  } = useProjects(notify);

  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState<CategoryKey>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [dragActive, setDragActive] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<Project | null>(null);
  const [pendingRemoveFolder, setPendingRemoveFolder] = useState<FolderGroup | null>(null);
  const [qrProject, setQrProject] = useState<Project | null>(null);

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
          const path = payload.paths[0];
          if (path) void addPath(path);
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
  }, [addPath]);

  const pickFolder = useCallback(async () => {
    const picked = await open({ directory: true, multiple: false, title: "选择项目文件夹" });
    if (typeof picked === "string") await addPath(picked);
  }, [addPath]);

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

  const requestRemoveFolder = useCallback((group: FolderGroup) => {
    setPendingRemoveFolder(group);
  }, []);

  const confirmRemoveFolder = useCallback(async () => {
    if (!pendingRemoveFolder) return;
    const { key, name, projects: items } = pendingRemoveFolder;
    try {
      // 逐个移除，后端会先终止仍在运行的进程
      for (const project of items) {
        await remove(project.id);
      }
      if (selected && items.some((project) => project.id === selected)) setSelected(null);
      if (selectedFolder === key) setSelectedFolder(null);
      notify(`已移除文件夹「${name}」`);
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setPendingRemoveFolder(null);
    }
  }, [pendingRemoveFolder, remove, notify, selected, selectedFolder]);

  const openLink = useCallback(
    async (project: Project) => {
      if (!project.port) return;
      try {
        await openUrl(await getProjectUrl(project.port));
      } catch (error) {
        notify(String(error), "error");
      }
    },
    [notify],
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

  const toggleFolder = useCallback((key: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const openFolder = useCallback((key: string) => {
    setSelected(null);
    setSelectedFolder(key);
  }, []);

  const startGroup = useCallback(
    (list: Project[]) => {
      const targets = list.filter((project) => {
        const status = runs[project.id]?.status ?? "stopped";
        return status === "stopped" || status === "error";
      });
      void Promise.all(targets.map((project) => start(project.id)));
    },
    [runs, start],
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

  const counts = useMemo(() => {
    const running = projects.filter((project) => isActive(runs[project.id])).length;
    return { all: projects.length, running, stopped: projects.length - running };
  }, [projects, runs]);

  const categoryCounts = useMemo(() => {
    const result = {} as Record<CategoryKey, number>;
    for (const meta of CATEGORY_META) {
      result[meta.key] = projects.filter((project) => matchCategory(project, meta.key)).length;
    }
    return result;
  }, [projects]);

  const visible = useMemo(() => {
    let list = projects;
    if (filter === "running") list = list.filter((project) => isActive(runs[project.id]));
    if (filter === "stopped") list = list.filter((project) => !isActive(runs[project.id]));
    if (category !== "all") list = list.filter((project) => matchCategory(project, category));
    return list;
  }, [projects, runs, filter, category]);

  const folderGroups = useMemo(() => {
    const map = new Map<string, FolderGroup>();
    for (const project of visible) {
      const path = parentPath(project.path);
      const key = path.toLowerCase();
      const group = map.get(key);
      if (group) {
        group.projects.push(project);
      } else {
        map.set(key, { key, path, name: folderName(path), projects: [project] });
      }
    }
    return map;
  }, [visible]);

  const treeItems = useMemo(() => {
    const items: TreeItem[] = [];
    const seen = new Set<string>();
    for (const project of visible) {
      const key = parentPath(project.path).toLowerCase();
      const group = folderGroups.get(key);
      if (!group || group.projects.length < 2) {
        items.push({ kind: "project", project });
        continue;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ kind: "folder", group });
    }
    return items;
  }, [visible, folderGroups]);

  const treeKeys = useMemo(() => treeItems.map(treeKey), [treeItems]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const oldIndex = treeKeys.indexOf(String(active.id));
      const newIndex = treeKeys.indexOf(String(over.id));
      if (oldIndex < 0 || newIndex < 0) return;
      const next = arrayMove(treeItems, oldIndex, newIndex);
      // 文件夹作为一个整体移动，展开成项目 id 顺序后持久化
      const ids = next.flatMap((item) =>
        item.kind === "folder"
          ? item.group.projects.map((project) => project.id)
          : [item.project.id],
      );
      void reorder(ids);
    },
    [treeItems, treeKeys, reorder],
  );

  const selectedGroupRaw = selectedFolder ? folderGroups.get(selectedFolder) : undefined;
  const selectedFolderGroup =
    selectedGroupRaw && selectedGroupRaw.projects.length >= 2 ? selectedGroupRaw : null;

  const selectedProject = projects.find((project) => project.id === selected) ?? null;
  const allStarted =
    projects.length > 0 && projects.every((project) => isActive(runs[project.id]));
  const title = CATEGORY_META.find((meta) => meta.key === category)?.label ?? "全部项目";

  const renderProjectCard = (project: Project, dragHandle?: ReactNode) => (
    <ProjectCard
      key={project.id}
      project={project}
      dragHandle={dragHandle}
      run={runs[project.id]}
      onSelect={setSelected}
      onStart={(id) => void start(id)}
      onStop={(id) => void stop(id)}
      onRestart={(id) => void restart(id)}
      onRemove={requestRemove}
      onOpenLink={(project) => void openLink(project)}
      onReveal={(project) => void openInExplorer(project.path)}
      onCopyPath={(project) => void copyPath(project)}
      onShowQr={(project) => setQrProject(project)}
    />
  );

  return (
    <>
      <ProjectFilters filter={filter} onChange={setFilter} counts={counts} />

      <main className="content">
        <header className="content-header">
          <div>
            <div className="breadcrumb">
              <span>项目管理</span>
              <ChevronRight size={11} />
              <span>项目</span>
            </div>
            <h1>{title}</h1>
            <p className="subtitle">
              共 {projects.length} 个项目 · {counts.running} 个运行中
            </p>
          </div>
        </header>

        <div className="action-bar">
          <div className="category-tabs">
            {CATEGORY_META.filter(
              (meta) => meta.key === "all" || categoryCounts[meta.key] > 0,
            ).map((meta) => (
              <button
                key={meta.key}
                className={`category-tab${category === meta.key ? " active" : ""}`}
                onClick={() => setCategory(meta.key)}
              >
                {meta.label}
              </button>
            ))}
          </div>
          <div className="action-buttons">
            {!allStarted ? (
              <Tip label="一键启动" placement="bottom">
                <button
                  className="btn btn-secondary btn-icon"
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
                className="btn btn-secondary btn-icon"
                onClick={() => void stopAll()}
                disabled={counts.running === 0}
                aria-label="一键结束"
              >
                <Square size={11} fill="currentColor" />
              </button>
            </Tip>
            <Tip label="重新扫描全部项目" placement="bottom">
              <button
                className="btn btn-secondary btn-icon"
                onClick={performRescan}
                disabled={projects.length === 0}
                aria-label="重新扫描"
              >
                <RefreshCw size={13} />
              </button>
            </Tip>
            <Tip label="添加文件夹" placement="bottom">
              <button
                className="btn btn-primary btn-icon"
                onClick={() => void pickFolder()}
                aria-label="添加文件夹"
              >
                <FolderPlus size={15} />
              </button>
            </Tip>
          </div>
        </div>

        <section className="content-scroll">
          {projects.length === 0 ? (
            <EmptyState onPick={() => void pickFolder()} />
          ) : visible.length === 0 ? (
            <div className="filter-empty">该分类下暂无项目</div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext items={treeKeys} strategy={verticalListSortingStrategy}>
                <div className="grid">
                  {treeItems.map((item) => {
                    const key = treeKey(item);

                    if (item.kind === "project") {
                      return (
                        <SortableItem key={key} id={key}>
                          {(handle) => renderProjectCard(item.project, handle)}
                        </SortableItem>
                      );
                    }

                    const { group } = item;
                    return (
                      <SortableItem key={key} id={key}>
                        {(handle) => (
                          <FolderCard
                            path={group.path}
                            name={group.name}
                            projects={group.projects}
                            runs={runs}
                            expanded={expandedFolders.has(group.key)}
                            onToggle={() => toggleFolder(group.key)}
                            onOpen={() => openFolder(group.key)}
                            onStartAll={() => startGroup(group.projects)}
                            onStopAll={() => stopGroup(group.projects)}
                            onRemove={() => requestRemoveFolder(group)}
                            dragHandle={handle}
                          >
                            {group.projects.map((project) => renderProjectCard(project))}
                          </FolderCard>
                        )}
                      </SortableItem>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </section>
      </main>

      {selectedProject || selectedFolderGroup ? (
        <div
          className="drawer-backdrop"
          onClick={() => {
            setSelected(null);
            setSelectedFolder(null);
          }}
        />
      ) : null}

      {selectedProject ? (
        <ProjectDetail
          key={selectedProject.id}
          project={selectedProject}
          run={runs[selectedProject.id]}
          logs={logs[selectedProject.id] ?? []}
          onClose={() => setSelected(null)}
          onStart={() => void start(selectedProject.id)}
          onRunScript={(command, port) => void runScript(selectedProject.id, command, port)}
          onOpenLink={() => void openLink(selectedProject)}
          onReveal={() => void openInExplorer(selectedProject.path)}
          onClearLogs={() => clearLogs(selectedProject.id)}
          onCopyLogs={() => copyLogs(logs[selectedProject.id] ?? [])}
          onCleanModules={() => cleanModules(selectedProject.id)}
          onRemove={() => requestRemove(selectedProject)}
        />
      ) : null}

      {selectedFolderGroup ? (
        <FolderDetail
          key={selectedFolderGroup.key}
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

      <QrDialog project={qrProject} onClose={() => setQrProject(null)} />

      <ConfirmDialog
        open={pendingRemove !== null}
        title="删除项目"
        message={`确定从工具箱移除「${pendingRemove ? projectLabel(pendingRemove) : ""}」吗？若项目正在运行会先终止进程，项目文件不会被删除。`}
        onClose={() => setPendingRemove(null)}
        onConfirm={() => void confirmRemove()}
      />

      <ConfirmDialog
        open={pendingRemoveFolder !== null}
        title="删除文件夹"
        message={`确定从工具箱移除文件夹「${pendingRemoveFolder?.name ?? ""}」下的 ${
          pendingRemoveFolder?.projects.length ?? 0
        } 个项目吗？运行中的项目会先终止进程，项目文件不会被删除。`}
        onClose={() => setPendingRemoveFolder(null)}
        onConfirm={() => void confirmRemoveFolder()}
      />

      {dragActive ? <div className="drop-overlay" /> : null}

      {scanning ? (
        <div className="scan-overlay">
          <div className="scan-card">
            <Loader2 size={18} className="spin" />
            <span>正在扫描项目…</span>
          </div>
        </div>
      ) : null}
    </>
  );
}

function SortableItem({
  id,
  children,
}: {
  id: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : undefined,
  };

  const handle = (
    <Tip label="拖拽排序" placement="bottom">
      <button
        ref={setActivatorNodeRef}
        className="icon-btn drag-handle"
        aria-label="拖拽排序"
        {...attributes}
        {...listeners}
      >
        <GripVertical size={13} />
      </button>
    </Tip>
  );

  return (
    <div ref={setNodeRef} className="sortable-item" style={style}>
      {children(handle)}
    </div>
  );
}

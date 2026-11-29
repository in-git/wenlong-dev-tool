import { useCallback, useEffect, useMemo, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { ChevronRight, FolderPlus, Loader2, Play, RefreshCw, Square } from "lucide-react";
import { openInExplorer } from "../../api";
import { CATEGORY_META, formatTime, matchCategory, type CategoryKey } from "../../kinds";
import type { LogLine, Project } from "../../types";
import Tip from "../../components/Tip";
import ProjectCard from "./components/ProjectCard";
import ProjectDetail from "./components/ProjectDetail";
import ProjectFilters, { type Filter } from "./components/ProjectFilters";
import EmptyState from "./components/EmptyState";
import QrDialog from "./components/QrDialog";
import RemoveProjectDialog from "./components/RemoveProjectDialog";
import { isActive, useProjects } from "./hooks/useProjects";

let lastToast = { text: "", at: 0 };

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
    runCommand,
    saveAlias,
    remove,
    clearLogs,
  } = useProjects(notify);

  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState<CategoryKey>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<Project | null>(null);
  const [qrProject, setQrProject] = useState<Project | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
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

  const openLink = useCallback(
    async (project: Project) => {
      if (!project.port) return;
      try {
        await openUrl(`http://localhost:${project.port}`);
      } catch (error) {
        notify(String(error), "error");
      }
    },
    [notify],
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
    return [...list].sort((a, b) => b.runCount - a.runCount);
  }, [projects, runs, filter, category]);

  const selectedProject = projects.find((project) => project.id === selected) ?? null;
  const allStarted =
    projects.length > 0 && projects.every((project) => isActive(runs[project.id]));
  const title = CATEGORY_META.find((meta) => meta.key === category)?.label ?? "全部项目";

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
            <div className="grid">
              {visible.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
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
              ))}
            </div>
          )}
        </section>
      </main>

      {selectedProject ? (
        <div className="drawer-backdrop" onClick={() => setSelected(null)} />
      ) : null}

      {selectedProject ? (
        <ProjectDetail
          key={selectedProject.id}
          project={selectedProject}
          run={runs[selectedProject.id]}
          logs={logs[selectedProject.id] ?? []}
          onClose={() => setSelected(null)}
          onStart={() => void start(selectedProject.id)}
          onSaveAlias={async (alias) => {
            try {
              await saveAlias(selectedProject.id, alias);
              notify(alias ? "别名已保存" : "别名已清除");
            } catch (error) {
              notify(String(error), "error");
            }
          }}
          onRunScript={(command) => void runScript(selectedProject.id, command)}
          onOpenLink={() => void openLink(selectedProject)}
          onRunCommand={(command) => runCommand(selectedProject.id, command)}
          onReveal={() => void openInExplorer(selectedProject.path)}
          onClearLogs={() => clearLogs(selectedProject.id)}
          onCopyLogs={() => copyLogs(logs[selectedProject.id] ?? [])}
          onRemove={() => requestRemove(selectedProject)}
        />
      ) : null}

      <QrDialog project={qrProject} onClose={() => setQrProject(null)} />

      <RemoveProjectDialog
        project={pendingRemove}
        onClose={() => setPendingRemove(null)}
        onConfirm={() => void confirmRemove()}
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

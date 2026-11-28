import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Modal, Toast, toast } from "@heroui/react";
import { QRCodeSVG } from "qrcode.react";
import { ChevronRight, FolderPlus, Loader2, Play, RefreshCw, Square } from "lucide-react";
import TitleBar from "./components/TitleBar";
import ProjectRail from "./components/ProjectRail";
import Sidebar, { type Filter } from "./components/Sidebar";
import EmptyState from "./components/EmptyState";
import ProjectCard from "./components/ProjectCard";
import ProjectDetail from "./components/ProjectDetail";
import Tip from "./components/Tip";
import {
  hideMainWindow,
  listProjects,
  listRunning,
  openInExplorer,
  quitApp,
  removeProject,
  rescanProjects,
  restartProject,
  scanAndAdd,
  startProject,
  stopProject,
  updateProjectCommand,
} from "./api";
import { CATEGORY_META, formatTime, matchCategory, type CategoryKey } from "./kinds";
import type { LogEvent, LogLine, PortEvent, Project, RunState, StatusEvent } from "./types";

const isActive = (state?: RunState) =>
  state?.status === "running" || state?.status === "starting" || state?.status === "stopping";

let scanInFlight = false;
let lastScanPath = "";
let lastScanAt = 0;
let lastToast = { text: "", at: 0 };

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState<CategoryKey>("all");
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [logs, setLogs] = useState<Record<string, LogLine[]>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<Project | null>(null);
  const [qrProject, setQrProject] = useState<Project | null>(null);
  const [closePrompt, setClosePrompt] = useState(false);
  const [pendingRescan, setPendingRescan] = useState(false);

  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("wl-theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("wl-theme", dark ? "dark" : "light");
  }, [dark]);

  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    const now = Date.now();
    if (lastToast.text === text && now - lastToast.at < 800) return;
    lastToast = { text, at: now };
    if (tone === "error") {
      toast.danger(text);
    } else {
      toast.success(text);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [list, running] = await Promise.all([listProjects(), listRunning()]);
        setProjects(list);
        setRuns(
          Object.fromEntries(
            running.map((item) => [item.id, { status: "running", pid: item.pid } as RunState]),
          ),
        );
      } catch (error) {
        notify(String(error), "error");
      }
    })();
  }, [notify]);

  useEffect(() => {
    const statusSub = listen<StatusEvent>("project-status", (event) => {
      const { id, status, pid, exitCode } = event.payload;
      setRuns((prev) => {
        const before = prev[id];
        return {
          ...prev,
          [id]: {
            status,
            pid: pid ?? before?.pid ?? null,
            exitCode: exitCode ?? null,
            ready: status === "running" ? before?.ready ?? false : false,
          },
        };
      });
    });
    const logSub = listen<LogEvent>("project-log", (event) => {
      const { id, stream, line, ts } = event.payload;
      setLogs((prev) => {
        const list = prev[id] ?? [];
        const next =
          list.length >= 500
            ? [...list.slice(list.length - 499), { stream, line, ts }]
            : [...list, { stream, line, ts }];
        return { ...prev, [id]: next };
      });
    });
    const portSub = listen<PortEvent>("project-port", (event) => {
      const { id, port } = event.payload;
      setProjects((prev) => prev.map((item) => (item.id === id ? { ...item, port } : item)));
      setRuns((prev) => {
        const before = prev[id] ?? { status: "running" as const, pid: null };
        return { ...prev, [id]: { ...before, ready: true } };
      });
    });
    return () => {
      void statusSub.then((fn) => fn());
      void logSub.then((fn) => fn());
      void portSub.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        event.preventDefault();
        setClosePrompt(true);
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
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handlePath = useCallback(
    async (path: string) => {
      const now = Date.now();
      if (scanInFlight || (path === lastScanPath && now - lastScanAt < 1500)) return;
      scanInFlight = true;
      lastScanPath = path;
      lastScanAt = now;
      setScanning(true);
      try {
        const outcome = await scanAndAdd(path);
        setProjects(await listProjects());
        if (outcome.added.length > 0) {
          notify("添加成功");
        } else if (outcome.duplicates.length > 0) {
          notify("项目已在工具箱中");
        } else {
          notify("没有识别到可运行的项目", "error");
        }
      } catch (error) {
        notify(String(error), "error");
      } finally {
        scanInFlight = false;
        setScanning(false);
      }
    },
    [notify],
  );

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
          if (path) void handlePath(path);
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
  }, [handlePath]);

  const pickFolder = useCallback(async () => {
    const picked = await open({ directory: true, multiple: false, title: "选择项目文件夹" });
    if (typeof picked === "string") await handlePath(picked);
  }, [handlePath]);

  const start = useCallback(
    async (id: string, command?: string) => {
      setRuns((prev) => ({ ...prev, [id]: { status: "starting", pid: prev[id]?.pid ?? null } }));
      try {
        const pid = await startProject(id, command);
        setRuns((prev) => ({ ...prev, [id]: { status: "running", pid } }));
        setProjects((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, runCount: item.runCount + 1 } : item,
          ),
        );
      } catch (error) {
        setRuns((prev) => ({ ...prev, [id]: { status: "error" } }));
        notify(String(error), "error");
      }
    },
    [notify],
  );

  const stop = useCallback(
    async (id: string) => {
      setRuns((prev) => ({ ...prev, [id]: { status: "stopping", pid: prev[id]?.pid ?? null } }));
      try {
        await stopProject(id);
      } catch (error) {
        notify(String(error), "error");
      }
    },
    [notify],
  );

  const restart = useCallback(
    async (id: string, command?: string) => {
      setRuns((prev) => ({ ...prev, [id]: { status: "starting", pid: prev[id]?.pid ?? null } }));
      try {
        const pid = await restartProject(id, command);
        setRuns((prev) => ({ ...prev, [id]: { status: "running", pid } }));
        setProjects((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, runCount: item.runCount + 1 } : item,
          ),
        );
      } catch (error) {
        setRuns((prev) => ({ ...prev, [id]: { status: "error" } }));
        notify(String(error), "error");
      }
    },
    [notify],
  );

  const runScript = useCallback(
    async (id: string, command: string) => {
      if (isActive(runs[id])) {
        await restart(id, command);
      } else {
        await start(id, command);
      }
    },
    [runs, start, restart],
  );

  const startAll = useCallback(async () => {
    const targets = projects.filter((project) => {
      const status = runs[project.id]?.status ?? "stopped";
      return status === "stopped" || status === "error";
    });
    await Promise.all(targets.map((project) => start(project.id)));
  }, [projects, runs, start]);

  const stopAll = useCallback(async () => {
    const targets = projects.filter((project) => {
      const status = runs[project.id]?.status ?? "stopped";
      return (
        status === "running" ||
        status === "starting" ||
        status === "installing" ||
        status === "stopping"
      );
    });
    await Promise.all(targets.map((project) => stop(project.id)));
  }, [projects, runs, stop]);

  const performRescan = useCallback(async () => {
    setScanning(true);
    try {
      const list = await rescanProjects();
      setProjects(list);
      setRuns({});
      setLogs({});
      setSelected(null);
      notify(`重新扫描完成，共 ${list.length} 个项目`);
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setScanning(false);
    }
  }, [notify]);

  const rescanAll = useCallback(() => {
    if (projects.length === 0) {
      notify("暂无可重新扫描的项目");
      return;
    }
    if (projects.some((project) => isActive(runs[project.id]))) {
      setPendingRescan(true);
      return;
    }
    void performRescan();
  }, [projects, runs, notify, performRescan]);

  const saveCommand = useCallback(
    async (id: string, command: string) => {
      try {
        await updateProjectCommand(id, command);
        setProjects((prev) =>
          prev.map((item) => (item.id === id ? { ...item, startCommand: command } : item)),
        );
        notify("启动命令已更新");
      } catch (error) {
        notify(String(error), "error");
        throw error;
      }
    },
    [notify],
  );

  const runCommand = useCallback(
    async (id: string, command: string) => {
      const value = command.trim();
      if (!value) return;
      const target = projects.find((item) => item.id === id);
      try {
        if (!target || value !== target.startCommand.trim()) {
          await saveCommand(id, value);
        }
        await runScript(id, value);
      } catch {
        // saveCommand 已提示错误
      }
    },
    [projects, saveCommand, runScript],
  );

  const requestRemove = useCallback((project: Project) => {
    setPendingRemove(project);
  }, []);

  const confirmRemove = useCallback(async () => {
    if (!pendingRemove) return;
    try {
      await removeProject(pendingRemove.id);
      setProjects((prev) => prev.filter((item) => item.id !== pendingRemove.id));
      setSelected(null);
      setPendingRemove(null);
      notify("已移除项目");
    } catch (error) {
      notify(String(error), "error");
    }
  }, [pendingRemove, notify]);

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
    <div className="app">
      <TitleBar dark={dark} onToggleTheme={() => setDark((value) => !value)} />
      <div className="body">
        <ProjectRail />
        <Sidebar filter={filter} onChange={setFilter} counts={counts} />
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
                  onClick={() => void rescanAll()}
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
            onRunScript={(command) => void runScript(selectedProject.id, command)}
            onOpenLink={() => void openLink(selectedProject)}
            onRunCommand={(command) => runCommand(selectedProject.id, command)}
            onReveal={() => void openInExplorer(selectedProject.path)}
            onClearLogs={() => setLogs((prev) => ({ ...prev, [selectedProject.id]: [] }))}
            onCopyLogs={() => copyLogs(logs[selectedProject.id] ?? [])}
            onRemove={() => requestRemove(selectedProject)}
          />
        ) : null}
      </div>

      <Modal
        isOpen={qrProject !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setQrProject(null);
        }}
      >
        <Modal.Backdrop>
          <Modal.Container size="sm" placement="center">
            <Modal.Dialog>
              <Modal.CloseTrigger />
              <Modal.Header>
                <Modal.Heading>扫码打开</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                {qrProject?.port ? (
                  <div className="qr-preview">
                    <div className="qr-box">
                      <QRCodeSVG
                        value={`http://localhost:${qrProject.port}`}
                        size={160}
                        bgColor="#ffffff"
                        fgColor="#000000"
                      />
                    </div>
                    <div className="qr-url">http://localhost:{qrProject.port}</div>
                    <div className="qr-hint">{qrProject.name}</div>
                  </div>
                ) : null}
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>

      <Modal
        isOpen={closePrompt}
        onOpenChange={(isOpen) => {
          if (!isOpen) setClosePrompt(false);
        }}
      >
        <Modal.Backdrop>
          <Modal.Container size="sm" placement="center">
            <Modal.Dialog>
              <Modal.CloseTrigger />
              <Modal.Header>
                <Modal.Heading>关闭工具箱</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <p className="modal-text">
                  是否让项目继续在后台运行？选择「后台运行」后，可从托盘图标重新打开主界面。
                </p>
              </Modal.Body>
              <Modal.Footer>
                <button className="btn btn-secondary" onClick={() => setClosePrompt(false)}>
                  取消
                </button>
                <button className="btn btn-danger" onClick={() => void quitApp()}>
                  退出程序
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    void hideMainWindow();
                    setClosePrompt(false);
                  }}
                >
                  后台运行
                </button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>

      <Modal
        isOpen={pendingRescan}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPendingRescan(false);
        }}
      >
        <Modal.Backdrop>
          <Modal.Container size="sm" placement="center">
            <Modal.Dialog>
              <Modal.CloseTrigger />
              <Modal.Header>
                <Modal.Heading>重新扫描项目</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <p className="modal-text">
                  重新扫描会先停止所有正在运行的项目服务，确定继续吗？
                </p>
              </Modal.Body>
              <Modal.Footer>
                <button className="btn btn-secondary" onClick={() => setPendingRescan(false)}>
                  取消
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => {
                    setPendingRescan(false);
                    void performRescan();
                  }}
                >
                  继续扫描
                </button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>

      <Toast.Provider placement="top" maxVisibleToasts={3} width={340} className="top-12" />

      {dragActive ? <div className="drop-overlay" /> : null}

      {scanning ? (
        <div className="scan-overlay">
          <div className="scan-card">
            <Loader2 size={18} className="spin" />
            <span>正在扫描项目…</span>
          </div>
        </div>
      ) : null}

      <Modal
        isOpen={pendingRemove !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPendingRemove(null);
        }}
      >
        <Modal.Backdrop>
          <Modal.Container size="sm" placement="center">
            <Modal.Dialog>
              <Modal.CloseTrigger />
              <Modal.Header>
                <Modal.Heading>删除项目</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <p className="modal-text">
                  确定从工具箱移除「{pendingRemove?.name}」吗？若项目正在运行会先终止进程，项目文件不会被删除。
                </p>
              </Modal.Body>
              <Modal.Footer>
                <button className="btn btn-secondary" onClick={() => setPendingRemove(null)}>
                  取消
                </button>
                <button className="btn btn-danger" onClick={() => void confirmRemove()}>
                  删除
                </button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </div>
  );
}

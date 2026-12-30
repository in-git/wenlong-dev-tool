import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { projectLabel } from "../../../kinds";
import {
  listProjects,
  listRoots,
  listRunning,
  readProjectLogPage,
  readProjectsLogs,
  removeRoot,
  removeNodeModules,
  removeProject,
  reorderProjects,
  reorderRoots as reorderRootsApi,
  restartProject,
  rescanProjects,
  scanAndAdd,
  setProjectAlias,
  startProject,
  stopProject,
} from "../../../api";
import type { LogLine, Project, RunState, StatusEvent } from "../../../types";

export type Notify = (text: string, tone?: "ok" | "error") => void;

export const isActive = (state?: RunState) =>
  state?.status === "running" || state?.status === "starting" || state?.status === "stopping";

function declaredPort(project: Project, command?: string): number | null {
  const tokens = (command || project.startCommand).trim().split(/\s+/);
  if (!["npm", "pnpm", "yarn", "bun"].includes(tokens[0])) return null;
  const name =
    tokens[1] === "run"
      ? tokens[2]
      : tokens[0] === "npm"
        ? undefined
        : tokens[1];
  if (!name) return null;
  return project.scripts.find((item) => item.name === name)?.port ?? null;
}

const LOG_PAGE_LINES = 120;
const LOG_MAX_LINES = 800;
let logSeq = 0;

interface LogCursorState {
  out: number;
  err: number;
  startOut: number;
  startErr: number;
  hasMore: boolean;
}

function parseLogLines(out: string, err: string, ts: number): LogLine[] {
  const lines: LogLine[] = [];
  for (const line of out.split("\n")) {
    if (line.trim()) lines.push({ stream: "stdout", line, ts, seq: ++logSeq });
  }
  for (const line of err.split("\n")) {
    if (line.trim()) lines.push({ stream: "stderr", line, ts, seq: ++logSeq });
  }
  return lines;
}

export function useProjects(notify: Notify) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [roots, setRoots] = useState<string[]>([]);
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [logs, setLogs] = useState<Record<string, LogLine[]>>({});
  const [scanning, setScanning] = useState(false);

  const logOffsets = useRef<Record<string, LogCursorState>>({});
  const logTailState = useRef<Record<string, "loading" | "ready">>({});
  const loadingHistory = useRef<Set<string>>(new Set());
  const logLengths = useRef<Record<string, number>>({});
  const logFocus = useRef<Set<string> | null>(null);
  const [logFocusKey, setLogFocusKey] = useState("");
  const scanState = useRef({ inFlight: false, path: "", at: 0 });
  const projectsRef = useRef<Project[]>([]);
  const runsRef = useRef<Record<string, RunState>>({});
  const startAt = useRef<Record<string, number>>({});
  const stoppedByUser = useRef<Record<string, boolean>>({});
  const startQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    runsRef.current = runs;
  }, [runs]);

  useEffect(() => {
    void (async () => {
      try {
        const [list, running, rootList] = await Promise.all([
          listProjects(),
          listRunning(),
          listRoots(),
        ]);
        setProjects(list);
        setRoots(rootList);
        setRuns(
          Object.fromEntries(
            running.map((item) => [
              item.id,
              {
                status: "running",
                pid: item.pid,
                startedAt: item.startedAt,
                command: item.command,
              } as RunState,
            ]),
          ),
        );
      } catch (error) {
        notify(String(error), "error");
      }
    })();
  }, [notify]);

  const applyProjectPort = useCallback((id: string, port: number) => {
    if (projectsRef.current.find((project) => project.id === id)?.port === port) return;
    setProjects((prev) =>
      prev.map((item) => (item.id === id ? { ...item, port } : item)),
    );
  }, []);

  useEffect(() => {
    const statusSub = listen<StatusEvent>("project-status", (event) => {
      const { id, status, pid, port, exitCode } = event.payload;
      if (status === "running" && port != null) {
        applyProjectPort(id, port);
      }

      if (status === "stopped") {
        const startedAt = startAt.current[id];
        const manual = stoppedByUser.current[id];
        delete startAt.current[id];
        delete stoppedByUser.current[id];
        // 启动后很快以非零码退出，视为启动失败并提示
        if (
          !manual &&
          startedAt &&
          exitCode != null &&
          exitCode !== 0 &&
          Date.now() - startedAt < 15000
        ) {
          const target = projectsRef.current.find((project) => project.id === id);
          notify(
            `启动失败：${target ? projectLabel(target) : id}（退出码 ${exitCode}），请查看运行日志`,
            "error",
          );
        }
      }

      if (status === "stopped" || status === "error") {
        logLengths.current[id] = Math.min(logLengths.current[id] ?? 0, 100);
        setLogs((prev) => {
          const list = prev[id];
          if (!list || list.length <= 100) return prev;
          return { ...prev, [id]: list.slice(-100) };
        });
        const cursor = logOffsets.current[id];
        if (cursor) {
          logOffsets.current[id] = {
            ...cursor,
            startOut: cursor.out,
            startErr: cursor.err,
            hasMore: false,
          };
        }
        delete logTailState.current[id];
      }

      setRuns((prev) => {
        const before = prev[id];
        const ended = status === "stopped" || status === "error";
        return {
          ...prev,
          [id]: {
            status,
            pid: pid ?? before?.pid ?? null,
            exitCode: exitCode ?? null,
            startedAt: ended ? undefined : before?.startedAt,
            ready: status === "running" ? before?.ready ?? false : false,
          },
        };
      });
    });
    const portSub = listen<{ id: string; port: number }>("project-port", (event) => {
      applyProjectPort(event.payload.id, event.payload.port);
    });
    return () => {
      void statusSub.then((fn) => fn());
      void portSub.then((fn) => fn());
    };
  }, [notify, applyProjectPort]);

  const loadTail = useCallback(async (id: string) => {
    try {
      const page = await readProjectLogPage(id, null, null, LOG_PAGE_LINES);
      logOffsets.current[id] = {
        out: page.outEnd,
        err: page.errEnd,
        startOut: page.outStart,
        startErr: page.errStart,
        hasMore: page.hasMore,
      };
      const lines = parseLogLines(page.out, page.err, Date.now());
      logLengths.current[id] = lines.length;
      if (lines.length > 0) {
        setLogs((prev) => ({ ...prev, [id]: lines }));
      }
    } finally {
      logTailState.current[id] = "ready";
    }
  }, []);

  const loadMoreLogs = useCallback(async (id: string): Promise<number> => {
    const cursor = logOffsets.current[id];
    if (!cursor?.hasMore || loadingHistory.current.has(id)) return 0;
    loadingHistory.current.add(id);
    try {
      const page = await readProjectLogPage(
        id,
        cursor.startOut,
        cursor.startErr,
        LOG_PAGE_LINES,
      );
      const current = logOffsets.current[id];
      if (!current) return 0;
      logOffsets.current[id] = {
        ...current,
        startOut: page.outStart,
        startErr: page.errStart,
        hasMore: page.hasMore,
      };
      const lines = parseLogLines(page.out, page.err, Date.now());
      if (lines.length > 0) {
        const total = (logLengths.current[id] ?? 0) + lines.length;
        const capped = total > LOG_MAX_LINES;
        logLengths.current[id] = capped ? LOG_MAX_LINES : total;
        setLogs((prev) => {
          const merged = [...lines, ...(prev[id] ?? [])];
          return { ...prev, [id]: capped ? merged.slice(merged.length - LOG_MAX_LINES) : merged };
        });
        if (capped) {
          logOffsets.current[id] = { ...logOffsets.current[id], hasMore: false };
        }
      }
      return lines.length;
    } catch {
      return 0;
    } finally {
      loadingHistory.current.delete(id);
    }
  }, []);

  const setLogFocus = useCallback((ids: string[]) => {
    const unique = [...new Set(ids)].sort();
    const key = unique.join("|");
    setLogFocusKey((prev) => (prev === key ? prev : key));
    logFocus.current = new Set(unique);
  }, []);

  // 日志读取落盘文件：初始只加载最后一页，向上滚动时按需加载更早内容
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let inFlight = false;
    let delay = 500;

    const pull = async () => {
      if (inFlight || stopped || document.hidden) return;
      const allIds = Object.keys(runsRef.current);
      for (const id of allIds) {
        if (!logTailState.current[id]) {
          logTailState.current[id] = "loading";
          void loadTail(id);
        }
      }
      const focus = logFocus.current;
      const ids = allIds.filter((id) => {
        if (logTailState.current[id] !== "ready") return false;
        const status = runsRef.current[id]?.status;
        const active = status === "running" || status === "starting" || status === "installing";
        if (!active) return false;
        if (status === "running" && focus !== null) return focus.has(id);
        return true;
      });
      if (ids.length === 0) {
        delay = 3000;
        schedule();
        return;
      }
      inFlight = true;
      const entries = ids.map((id) => ({
        id,
        outOffset: logOffsets.current[id]?.out ?? 0,
        errOffset: logOffsets.current[id]?.err ?? 0,
      }));
      try {
        const chunks = await readProjectsLogs(entries);
        if (stopped) return;
        const updates: Record<string, LogLine[]> = {};
        const ports: { id: string; port: number }[] = [];
        const ts = Date.now();
        let gotLines = false;

        for (const chunk of chunks) {
          if (chunk.truncated) {
            void loadTail(chunk.id);
            continue;
          }
          const cursor = logOffsets.current[chunk.id];
          if (cursor) {
            logOffsets.current[chunk.id] = {
              ...cursor,
              out: chunk.outOffset,
              err: chunk.errOffset,
            };
          }
          const lines = parseLogLines(chunk.out, chunk.err, ts);
          if (lines.length > 0) {
            gotLines = true;
            updates[chunk.id] = lines;
          }
          if (chunk.port) ports.push({ id: chunk.id, port: chunk.port });
        }

        if (gotLines) {
          for (const [id, lines] of Object.entries(updates)) {
            const total = (logLengths.current[id] ?? 0) + lines.length;
            logLengths.current[id] = Math.min(total, LOG_MAX_LINES);
          }
          setLogs((prev) => {
            const next = { ...prev };
            for (const [id, lines] of Object.entries(updates)) {
              const merged = [...(prev[id] ?? []), ...lines];
              next[id] = merged.length > LOG_MAX_LINES ? merged.slice(merged.length - LOG_MAX_LINES) : merged;
            }
            return next;
          });
        }

        if (ports.length > 0) {
          const portMap = new Map(ports.map((item) => [item.id, item.port]));
          setProjects((prev) => {
            let changed = false;
            const next = prev.map((item) => {
              const port = portMap.get(item.id);
              if (port === undefined || item.port === port) return item;
              const declared = declaredPort(item, runsRef.current[item.id]?.command ?? undefined);
              if (declared !== null && declared !== port) return item;
              changed = true;
              return { ...item, port };
            });
            return changed ? next : prev;
          });
          setRuns((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const id of portMap.keys()) {
              const before = next[id] ?? { status: "running" as const, pid: null };
              if (!before.ready) {
                next[id] = { ...before, ready: true };
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
        delay = gotLines ? 500 : Math.min(delay * 2, 3000);
      } catch {
        delay = Math.min(delay * 2, 3000);
      } finally {
        inFlight = false;
        schedule();
      }
    };

    const schedule = () => {
      if (stopped || document.hidden || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void pull();
      }, delay);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (timer !== undefined) {
          window.clearTimeout(timer);
          timer = undefined;
        }
      } else {
        delay = 500;
        schedule();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    void pull();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [loadTail, logFocusKey]);

  const addPaths = useCallback(
    async (paths: string[]) => {
      const state = scanState.current;
      if (state.inFlight || paths.length === 0) return;
      state.inFlight = true;
      setScanning(true);
      try {
        for (const path of paths) {
          const now = Date.now();
          if (path === state.path && now - state.at < 1500) continue;
          state.path = path;
          state.at = now;
          try {
            const outcome = await scanAndAdd(path);
            setProjects(await listProjects());
            setRoots(await listRoots());
            if (outcome.added.length > 0) {
              notify("添加成功");
            } else if (outcome.duplicates.length > 0) {
              notify("项目已在项目管理器中");
            } else {
              notify("没有识别到可运行的项目", "error");
            }
          } catch (error) {
            notify(String(error), "error");
          }
        }
      } finally {
        state.inFlight = false;
        setScanning(false);
      }
    },
    [notify],
  );

  const removeRootPath = useCallback(async (path: string) => {
    const ids = await removeRoot(path);
    const removed = new Set(ids);
    setProjects((prev) => prev.filter((item) => !removed.has(item.id)));
    setRoots((prev) => prev.filter((item) => item.toLowerCase() !== path.toLowerCase()));
    setRuns((prev) => {
      const next = { ...prev };
      for (const id of ids) delete next[id];
      return next;
    });
    setLogs((prev) => {
      const next = { ...prev };
      for (const id of ids) delete next[id];
      return next;
    });
    for (const id of ids) {
      delete logOffsets.current[id];
      delete logTailState.current[id];
      delete logLengths.current[id];
    }
    return ids;
  }, []);

  const rescan = useCallback(async () => {
    setScanning(true);
    try {
      const [list, running] = await Promise.all([rescanProjects(), listRunning()]);
      setProjects(list);
      setRuns(
        Object.fromEntries(
          running.map((item) => [
            item.id,
            {
              status: "running",
              pid: item.pid,
              startedAt: item.startedAt,
              command: item.command,
            } as RunState,
          ]),
        ),
      );
      notify(`重新扫描完成，共 ${list.length} 个项目`);
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setScanning(false);
    }
  }, [notify]);

  const syncCommands = useCallback(async () => {
    try {
      const running = await listRunning();
      const map = new Map(running.map((item) => [item.id, item.command]));
      setRuns((prev) => {
        const next = { ...prev };
        for (const [id, state] of Object.entries(prev)) {
          const command = map.get(id);
          if (command && state.command !== command) next[id] = { ...state, command };
        }
        return next;
      });
    } catch {
      // 单次获取失败不影响运行态展示
    }
  }, []);

  const start = useCallback(
    async (id: string, command?: string, port?: number | null) => {
      const startedAt = Date.now();
      startAt.current[id] = startedAt;
      delete stoppedByUser.current[id];
      setRuns((prev) => ({
        ...prev,
        [id]: { status: "starting", pid: prev[id]?.pid ?? null, startedAt },
      }));
      try {
        const pid = await startProject(id, command, port);
        setRuns((prev) => ({ ...prev, [id]: { status: "running", pid, startedAt } }));
        setProjects((prev) =>
          prev.map((item) => (item.id === id ? { ...item, runCount: item.runCount + 1 } : item)),
        );
        void syncCommands();
      } catch (error) {
        delete startAt.current[id];
        setRuns((prev) => ({ ...prev, [id]: { status: "error" } }));
        notify(String(error), "error");
      }
    },
    [notify, syncCommands],
  );

  const stop = useCallback(
    async (id: string) => {
      stoppedByUser.current[id] = true;
      setRuns((prev) => ({ ...prev, [id]: { status: "stopping", pid: prev[id]?.pid ?? null } }));
      try {
        await stopProject(id);
      } catch (error) {
        delete stoppedByUser.current[id];
        notify(String(error), "error");
      }
    },
    [notify],
  );

  const restart = useCallback(
    async (id: string, command?: string, port?: number | null) => {
      const startedAt = Date.now();
      startAt.current[id] = startedAt;
      delete stoppedByUser.current[id];
      setRuns((prev) => ({
        ...prev,
        [id]: { status: "starting", pid: prev[id]?.pid ?? null, startedAt },
      }));
      try {
        const pid = await restartProject(id, command, port);
        setRuns((prev) => ({ ...prev, [id]: { status: "running", pid, startedAt } }));
        setProjects((prev) =>
          prev.map((item) => (item.id === id ? { ...item, runCount: item.runCount + 1 } : item)),
        );
        void syncCommands();
      } catch (error) {
        delete startAt.current[id];
        setRuns((prev) => ({ ...prev, [id]: { status: "error" } }));
        notify(String(error), "error");
      }
    },
    [notify, syncCommands],
  );

  const runScript = useCallback(
    async (id: string, command: string, port?: number | null) => {
      if (isActive(runs[id])) {
        await restart(id, command, port);
      } else {
        await start(id, command, port);
      }
    },
    [runs, start, restart],
  );

  const startMany = useCallback(
    (ids: string[]) => {
      startQueue.current = startQueue.current
        .then(async () => {
          for (const id of ids) {
            const status = runsRef.current[id]?.status ?? "stopped";
            if (status === "stopped" || status === "error") {
              await start(id);
            }
          }
        })
        .catch(() => {});
      return startQueue.current;
    },
    [start],
  );

  const startAll = useCallback(() => {
    const targets = projects.filter((project) => {
      const status = runs[project.id]?.status ?? "stopped";
      return status === "stopped" || status === "error";
    });
    return startMany(targets.map((project) => project.id));
  }, [projects, runs, startMany]);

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

  const reorder = useCallback(
    async (ids: string[]) => {
      const previous = projectsRef.current;
      const byId = new Map(previous.map((project) => [project.id, project]));
      const included = new Set(ids);

      // 未参与排序（被筛选隐藏）的项目跟在它前面的可见项目之后，避免被甩到列表末尾
      const hiddenAfter = new Map<string, Project[]>();
      let anchor = "";
      for (const project of previous) {
        if (included.has(project.id)) {
          anchor = project.id;
          continue;
        }
        const bucket = hiddenAfter.get(anchor) ?? [];
        bucket.push(project);
        hiddenAfter.set(anchor, bucket);
      }

      const next: Project[] = [...(hiddenAfter.get("") ?? [])];
      for (const id of ids) {
        const project = byId.get(id);
        if (!project) continue;
        next.push(project);
        const hidden = hiddenAfter.get(id);
        if (hidden) next.push(...hidden);
      }

      setProjects(next);
      try {
        await reorderProjects(next.map((project) => project.id));
      } catch (error) {
        setProjects(previous);
        notify(String(error), "error");
      }
    },
    [notify],
  );

  const reorderRoots = useCallback(
    async (nextRoots: string[]) => {
      const previous = roots;
      setRoots(nextRoots);
      try {
        await reorderRootsApi(nextRoots);
      } catch (error) {
        setRoots(previous);
        notify(String(error), "error");
      }
    },
    [roots, notify],
  );

  const remove = useCallback(async (id: string) => {
    await removeProject(id);
    setProjects((prev) => prev.filter((item) => item.id !== id));
    setRuns((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setLogs((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    delete logOffsets.current[id];
    delete logTailState.current[id];
    delete logLengths.current[id];
  }, []);

  const setAlias = useCallback(async (id: string, alias: string | null) => {
    await setProjectAlias(id, alias);
    setProjects((prev) =>
      prev.map((item) => (item.id === id ? { ...item, alias } : item)),
    );
  }, []);

  const clearLogs = useCallback((id: string) => {
    logLengths.current[id] = 0;
    setLogs((prev) => ({ ...prev, [id]: [] }));
    const cursor = logOffsets.current[id];
    if (cursor) {
      logOffsets.current[id] = {
        ...cursor,
        startOut: cursor.out,
        startErr: cursor.err,
        hasMore: false,
      };
    }
  }, []);

  const cleanNodeModules = useCallback(async (id: string) => {
    await removeNodeModules(id);
  }, []);

  return {
    projects,
    roots,
    runs,
    logs,
    loadMoreLogs,
    setLogFocus,
    scanning,
    addPaths,
    removeRootPath,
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
    clearLogs,
    cleanNodeModules,
  };
}

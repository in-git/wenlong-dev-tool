import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { projectLabel } from "../../../kinds";
import {
  listOccupiedProjects,
  listProjects,
  listRoots,
  listRunning,
  readProjectLog,
  removeRoot,
  removeNodeModules,
  removeProject,
  reorderProjects,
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

export function useProjects(notify: Notify) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [roots, setRoots] = useState<string[]>([]);
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [logs, setLogs] = useState<Record<string, LogLine[]>>({});
  const [scanning, setScanning] = useState(false);

  const logOffsets = useRef<Record<string, { out: number; err: number }>>({});
  const scanState = useRef({ inFlight: false, path: "", at: 0 });
  const projectsRef = useRef<Project[]>([]);
  const startAt = useRef<Record<string, number>>({});
  const stoppedByUser = useRef<Record<string, boolean>>({});

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const syncOccupied = useCallback(async () => {
    try {
      const ids = await listOccupiedProjects();
      const occupied = new Set(ids);
      setRuns((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const id of occupied) {
          const current = next[id];
          if (!current || current.status === "stopped" || current.status === "error") {
            const project = projectsRef.current.find((item) => item.id === id);
            next[id] = {
              status: "running",
              command: project?.startCommand ?? null,
              external: true,
            };
            changed = true;
          }
        }
        for (const [id, state] of Object.entries(next)) {
          if (state.external && !occupied.has(id)) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    } catch {
      // 单次探测失败不影响下一轮
    }
  }, []);

  useEffect(() => {
    void syncOccupied();
    const timer = window.setInterval(() => void syncOccupied(), 1200);
    return () => window.clearInterval(timer);
  }, [syncOccupied]);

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

  useEffect(() => {
    const statusSub = listen<StatusEvent>("project-status", (event) => {
      const { id, status, pid, exitCode } = event.payload;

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
    return () => {
      void statusSub.then((fn) => fn());
    };
  }, [notify]);

  // 日志读取落盘文件：即使软件退出/重启，输出也不会中断
  useEffect(() => {
    const ids = Object.keys(runs);
    if (ids.length === 0) return;
    let stopped = false;

    const pull = async () => {
      for (const id of ids) {
        if (stopped) return;
        const offset = logOffsets.current[id] ?? { out: 0, err: 0 };
        try {
          const chunk = await readProjectLog(id, offset.out, offset.err);
          if (stopped) return;
          logOffsets.current[id] = { out: chunk.outOffset, err: chunk.errOffset };

          const lines: LogLine[] = [];
          const ts = Date.now();
          if (chunk.out) {
            for (const line of chunk.out.split("\n")) {
              if (line.trim()) lines.push({ stream: "stdout", line, ts });
            }
          }
          if (chunk.err) {
            for (const line of chunk.err.split("\n")) {
              if (line.trim()) lines.push({ stream: "stderr", line, ts });
            }
          }

          if (lines.length > 0 || chunk.truncated) {
            setLogs((prev) => {
              const base = chunk.truncated ? [] : prev[id] ?? [];
              const merged = [...base, ...lines];
              return {
                ...prev,
                [id]: merged.length > 500 ? merged.slice(merged.length - 500) : merged,
              };
            });
          }

          if (chunk.port) {
            setProjects((prev) => {
              const target = prev.find((item) => item.id === id);
              if (!target || target.port === chunk.port) return prev;
              return prev.map((item) =>
                item.id === id ? { ...item, port: chunk.port } : item,
              );
            });
            setRuns((prev) => {
              const before = prev[id] ?? { status: "running" as const, pid: null };
              return before.ready ? prev : { ...prev, [id]: { ...before, ready: true } };
            });
          }
        } catch {
          // 单次读取失败不影响下一轮
        }
      }
    };

    void pull();
    const timer = window.setInterval(() => void pull(), 800);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [runs]);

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
            void syncOccupied();
            if (outcome.added.length > 0) {
              notify("添加成功");
            } else if (outcome.duplicates.length > 0) {
              notify("项目已在工具箱中");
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
    [notify, syncOccupied],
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
    for (const id of ids) delete logOffsets.current[id];
    return ids;
  }, []);

  const rescan = useCallback(async () => {
    setScanning(true);
    try {
      const list = await rescanProjects();
      setProjects(list);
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
  }, []);

  const setAlias = useCallback(async (id: string, alias: string | null) => {
    await setProjectAlias(id, alias);
    setProjects((prev) =>
      prev.map((item) => (item.id === id ? { ...item, alias } : item)),
    );
  }, []);

  const clearLogs = useCallback((id: string) => {
    setLogs((prev) => ({ ...prev, [id]: [] }));
  }, []);

  const cleanNodeModules = useCallback(async (id: string) => {
    await removeNodeModules(id);
  }, []);

  return {
    projects,
    roots,
    runs,
    logs,
    scanning,
    addPaths,
    removeRootPath,
    rescan,
    start,
    stop,
    restart,
    runScript,
    startAll,
    stopAll,
    reorder,
    remove,
    setAlias,
    clearLogs,
    cleanNodeModules,
  };
}

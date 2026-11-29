import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { projectLabel } from "../../../kinds";
import {
  listProjects,
  listRunning,
  readProjectLog,
  removeProject,
  restartProject,
  rescanProjects,
  scanAndAdd,
  startProject,
  stopProject,
  updateProjectAlias,
  updateProjectCommand,
} from "../../../api";
import type { LogLine, Project, RunState, StatusEvent } from "../../../types";

export type Notify = (text: string, tone?: "ok" | "error") => void;

export const isActive = (state?: RunState) =>
  state?.status === "running" || state?.status === "starting" || state?.status === "stopping";

export function useProjects(notify: Notify) {
  const [projects, setProjects] = useState<Project[]>([]);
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

  const addPath = useCallback(
    async (path: string) => {
      const now = Date.now();
      const state = scanState.current;
      if (state.inFlight || (path === state.path && now - state.at < 1500)) return;
      state.inFlight = true;
      state.path = path;
      state.at = now;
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
        state.inFlight = false;
        setScanning(false);
      }
    },
    [notify],
  );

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

  const start = useCallback(
    async (id: string, command?: string) => {
      startAt.current[id] = Date.now();
      delete stoppedByUser.current[id];
      setRuns((prev) => ({ ...prev, [id]: { status: "starting", pid: prev[id]?.pid ?? null } }));
      try {
        const pid = await startProject(id, command);
        setRuns((prev) => ({ ...prev, [id]: { status: "running", pid } }));
        setProjects((prev) =>
          prev.map((item) => (item.id === id ? { ...item, runCount: item.runCount + 1 } : item)),
        );
      } catch (error) {
        delete startAt.current[id];
        setRuns((prev) => ({ ...prev, [id]: { status: "error" } }));
        notify(String(error), "error");
      }
    },
    [notify],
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
    async (id: string, command?: string) => {
      startAt.current[id] = Date.now();
      delete stoppedByUser.current[id];
      setRuns((prev) => ({ ...prev, [id]: { status: "starting", pid: prev[id]?.pid ?? null } }));
      try {
        const pid = await restartProject(id, command);
        setRuns((prev) => ({ ...prev, [id]: { status: "running", pid } }));
        setProjects((prev) =>
          prev.map((item) => (item.id === id ? { ...item, runCount: item.runCount + 1 } : item)),
        );
      } catch (error) {
        delete startAt.current[id];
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

  const saveAlias = useCallback(async (id: string, alias: string | null) => {
    await updateProjectAlias(id, alias);
    setProjects((prev) =>
      prev.map((project) => (project.id === id ? { ...project, alias } : project)),
    );
  }, []);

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

  const clearLogs = useCallback((id: string) => {
    setLogs((prev) => ({ ...prev, [id]: [] }));
  }, []);

  return {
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
  };
}

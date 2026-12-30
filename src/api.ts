import { invoke } from "@tauri-apps/api/core";
import type {
  AddOutcome,
  LogCursor,
  LogPage,
  Project,
  ProjectLogChunk,
  RunningInfo,
} from "./types";

export const scanAndAdd = (path: string) =>
  invoke<AddOutcome>("scan_and_add", { path });

export const listProjects = () => invoke<Project[]>("list_projects");

export const listRoots = () => invoke<string[]>("list_roots");

export const removeRoot = (path: string) => invoke<string[]>("remove_root", { path });

export const reorderProjects = (ids: string[]) =>
  invoke<void>("reorder_projects", { ids });

export const reorderRoots = (roots: string[]) =>
  invoke<void>("reorder_roots", { roots });

export const rescanProjects = () => invoke<Project[]>("rescan_projects");

export const removeProject = (id: string) =>
  invoke<void>("remove_project", { id });

export const setProjectAlias = (id: string, alias: string | null) =>
  invoke<void>("set_project_alias", { id, alias });

export const removeNodeModules = (id: string) =>
  invoke<void>("remove_node_modules", { id });

export const startProject = (id: string, command?: string, port?: number | null) =>
  invoke<number>("start_project", { id, command: command ?? null, port: port ?? null });

export const stopProject = (id: string) => invoke<void>("stop_project", { id });

export const restartProject = (id: string, command?: string, port?: number | null) =>
  invoke<number>("restart_project", { id, command: command ?? null, port: port ?? null });

export const listRunning = () => invoke<RunningInfo[]>("list_running");

export const readProjectsLogs = (entries: LogCursor[]) =>
  invoke<ProjectLogChunk[]>("read_projects_logs", { entries });

export const readProjectLogPage = (
  id: string,
  beforeOut: number | null,
  beforeErr: number | null,
  maxLines = 120,
) =>
  invoke<LogPage>("read_project_log_page", {
    id,
    beforeOut,
    beforeErr,
    maxLines,
  });

export const openInExplorer = (path: string) =>
  invoke<void>("open_in_explorer", { path });

export const hideMainWindow = () => invoke<void>("hide_main_window");

export const quitApp = () => invoke<void>("quit_app");

export const isAutostartEnabled = () =>
  invoke<boolean>("plugin:autostart|is_enabled");

export const setAutostart = (enabled: boolean) =>
  invoke<void>(enabled ? "plugin:autostart|enable" : "plugin:autostart|disable");

let lanAddressPromise: Promise<string | null> | null = null;

export const getLanAddress = () => {
  if (!lanAddressPromise) {
    lanAddressPromise = invoke<string | null>("get_lan_address").catch(() => null);
  }
  return lanAddressPromise;
};

export const getProjectUrl = async (port: number, basePath?: string | null) =>
  `http://localhost:${port}${basePath ?? ""}`;

export const getProjectShareUrl = async (port: number, basePath?: string | null) => {
  const host = await getLanAddress();
  return host ? `http://${host}:${port}${basePath ?? ""}` : null;
};

import { invoke } from "@tauri-apps/api/core";
import type { AddOutcome, Project, RunningInfo } from "./types";

export const scanAndAdd = (path: string) =>
  invoke<AddOutcome>("scan_and_add", { path });

export const listProjects = () => invoke<Project[]>("list_projects");

export const rescanProjects = () => invoke<Project[]>("rescan_projects");

export const removeProject = (id: string) =>
  invoke<void>("remove_project", { id });

export const startProject = (id: string, command?: string) =>
  invoke<number>("start_project", { id, command: command ?? null });

export const stopProject = (id: string) => invoke<void>("stop_project", { id });

export const restartProject = (id: string, command?: string) =>
  invoke<number>("restart_project", { id, command: command ?? null });

export const updateProjectCommand = (id: string, command: string) =>
  invoke<void>("update_project_command", { id, command });

export const listRunning = () => invoke<RunningInfo[]>("list_running");

export const openInExplorer = (path: string) =>
  invoke<void>("open_in_explorer", { path });

export const hideMainWindow = () => invoke<void>("hide_main_window");

export const quitApp = () => invoke<void>("quit_app");

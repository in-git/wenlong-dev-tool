export type ProjectKind =
  | "node"
  | "java"
  | "kotlin"
  | "python"
  | "rust"
  | "go"
  | "php"
  | "dotnet"
  | "ruby"
  | "other";

export interface ProjectScript {
  name: string;
  command: string;
  port: number | null;
}

export interface Project {
  id: string;
  name: string;
  alias: string | null;
  path: string;
  kind: ProjectKind;
  framework: string | null;
  version: string | null;
  startCommand: string;
  port: number | null;
  basePath: string | null;
  description: string | null;
  scripts: ProjectScript[];
  addedAt: number;
  runCount: number;
}

export interface AddOutcome {
  added: Project[];
  duplicates: Project[];
  scannedDirs: number;
  truncated: boolean;
}

export interface RunningInfo {
  id: string;
  pid: number;
  command: string;
  startedAt: number;
}

export type RunStatus = "starting" | "installing" | "running" | "stopping" | "stopped" | "error";

export interface StatusEvent {
  id: string;
  status: RunStatus;
  pid?: number;
  port?: number | null;
  exitCode?: number | null;
}

export interface LogChunk {
  out: string;
  outOffset: number;
  err: string;
  errOffset: number;
  port: number | null;
  truncated: boolean;
}

export interface ProjectLogChunk extends LogChunk {
  id: string;
}

export interface LogCursor {
  id: string;
  outOffset: number;
  errOffset: number;
}

export interface LogPage {
  out: string;
  outStart: number;
  outEnd: number;
  err: string;
  errStart: number;
  errEnd: number;
  hasMore: boolean;
}

export interface LogLine {
  stream: "stdout" | "stderr";
  line: string;
  ts: number;
  seq: number;
}

export interface RunState {
  status: RunStatus;
  pid?: number | null;
  exitCode?: number | null;
  /** 启动时间戳（毫秒），停止后清空，用于展示运行时长 */
  startedAt?: number;
  /** 程序是否已在日志中输出真实端口（即启动完成，链接可用） */
  ready?: boolean;
  /** 实际执行的命令 */
  command?: string | null;
}

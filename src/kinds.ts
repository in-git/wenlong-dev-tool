import type { Project, ProjectKind } from "./types";

const FRONTEND_FRAMEWORKS = new Set([
  "React",
  "Vue",
  "Next.js",
  "Nuxt",
  "Angular",
  "Svelte",
  "SvelteKit",
  "Astro",
  "Vite",
  "Create React App",
]);

export type CategoryKey =
  | "all"
  | "frontend"
  | "java"
  | "node"
  | "python"
  | "go"
  | "rust"
  | "php"
  | "dotnet"
  | "ruby";

export const CATEGORY_META: { key: CategoryKey; label: string }[] = [
  { key: "all", label: "全部项目" },
  { key: "frontend", label: "前端" },
  { key: "java", label: "Java" },
  { key: "node", label: "Node.js" },
  { key: "python", label: "Python" },
  { key: "go", label: "Go" },
  { key: "rust", label: "Rust" },
  { key: "php", label: "PHP" },
  { key: "dotnet", label: ".NET" },
  { key: "ruby", label: "Ruby" },
];

/** 项目显示名：优先使用自定义名称 */
export function projectLabel(project: Project): string {
  return project.alias?.trim() || project.name;
}

function isFrontend(project: Project): boolean {
  return project.kind === "node" && FRONTEND_FRAMEWORKS.has(project.framework ?? "");
}

export function matchCategory(project: Project, key: CategoryKey): boolean {
  if (key === "all") return true;
  if (key === "frontend") return isFrontend(project);
  if (key === "java") return project.kind === "java" || project.kind === "kotlin";
  if (key === "node") return project.kind === "node" && !isFrontend(project);
  return project.kind === key;
}

interface KindMeta {
  label: string;
  mark: string;
  color: string;
}

export const KIND_META: Record<ProjectKind, KindMeta> = {
  node: { label: "Node.js", mark: "JS", color: "#3d9b41" },
  java: { label: "Java", mark: "J", color: "#e0671a" },
  kotlin: { label: "Kotlin", mark: "K", color: "#7f52ff" },
  python: { label: "Python", mark: "Py", color: "#3572a5" },
  rust: { label: "Rust", mark: "Rs", color: "#b7410e" },
  go: { label: "Go", mark: "Go", color: "#00a7d0" },
  php: { label: "PHP", mark: "PHP", color: "#6b63ad" },
  dotnet: { label: ".NET", mark: "C#", color: "#512bd4" },
  ruby: { label: "Ruby", mark: "Rb", color: "#cc342d" },
  other: { label: "Project", mark: "P", color: "#8e8e93" },
};

export function kindMeta(kind: string): KindMeta {
  return KIND_META[kind as ProjectKind] ?? KIND_META.other;
}

export function shortPath(path: string, max = 46): string {
  if (path.length <= max) return path;
  const parts = path.split(/[\\/]/);
  const tail = parts.slice(-2).join("\\");
  return `${parts[0]}\\…\\${tail}`;
}

export function normalizePath(path: string): string {
  const trimmed = path.trim().replace(/\//g, "\\");
  const stripped = trimmed.replace(/\\+$/, "");
  return /^[A-Za-z]:$/.test(stripped) ? `${stripped}\\` : stripped;
}

export function pathUnder(path: string, root: string): boolean {
  const p = normalizePath(path).toLowerCase();
  const r = normalizePath(root).toLowerCase();
  return p === r || p.startsWith(`${r.replace(/\\$/, "")}\\`);
}

export function folderName(path: string): string {
  const parts = normalizePath(path).split("\\").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

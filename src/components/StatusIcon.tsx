import { Circle, Loader2, Pause, Square, TriangleAlert, type LucideIcon } from "lucide-react";
import type { RunStatus } from "../types";
import Tip from "./Tip";

interface Props {
  status: RunStatus;
  exitCode?: number | null;
  placement?: "top" | "bottom" | "left" | "right";
}

interface Meta {
  label: string;
  tone: "running" | "pending" | "stopped" | "error";
  icon: LucideIcon;
  spin?: boolean;
  dot?: boolean;
}

export const STATUS_META: Record<RunStatus, Meta> = {
  starting: { label: "启动中", tone: "pending", icon: Loader2, spin: true },
  installing: { label: "安装依赖中", tone: "pending", icon: Loader2, spin: true },
  running: { label: "运行中", tone: "running", icon: Circle, dot: true },
  stopping: { label: "暂停中", tone: "pending", icon: Pause },
  stopped: { label: "已停止", tone: "stopped", icon: Square },
  error: { label: "启动失败", tone: "error", icon: TriangleAlert },
};

/** 统一的项目运行状态：图标 + 悬浮提示 */
export default function StatusIcon({ status, exitCode, placement = "top" }: Props) {
  const meta = STATUS_META[status] ?? STATUS_META.stopped;
  const Icon = meta.icon;
  const label =
    status === "stopped" && exitCode != null ? `${meta.label} · 退出码 ${exitCode}` : meta.label;

  return (
    <Tip label={label} placement={placement}>
      <span
        className={`inline-flex size-[18px] shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
          meta.tone === "running"
            ? "status-ripple relative bg-status-running-bg text-status-running"
            : meta.tone === "pending"
              ? "bg-status-pending-bg text-status-pending"
              : meta.tone === "error"
                ? "bg-status-error-bg text-red"
                : "bg-pill text-ink-3"
        }`}
        aria-label={label}
      >
        <Icon
          size={meta.dot ? 8 : 11}
          className={meta.spin ? "animate-spin" : undefined}
          fill={meta.dot ? "currentColor" : "none"}
          strokeWidth={meta.dot ? 0 : 2.2}
        />
      </span>
    </Tip>
  );
}

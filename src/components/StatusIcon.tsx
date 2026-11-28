import { Loader2, Pause, Play, Square, TriangleAlert, type LucideIcon } from "lucide-react";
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
}

const STATUS_META: Record<RunStatus, Meta> = {
  starting: { label: "启动中", tone: "pending", icon: Loader2, spin: true },
  installing: { label: "安装依赖中", tone: "pending", icon: Loader2, spin: true },
  running: { label: "运行中", tone: "running", icon: Play },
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
      <span className={`pstatus ${meta.tone}`} aria-label={label}>
        <Icon
          size={11}
          className={meta.spin ? "spin" : undefined}
          fill={meta.tone === "running" ? "currentColor" : "none"}
          strokeWidth={2.2}
        />
      </span>
    </Tip>
  );
}

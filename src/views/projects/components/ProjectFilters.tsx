import { Activity, Boxes, CircleStop } from "lucide-react";

export type Filter = "all" | "running" | "stopped";

interface Props {
  filter: Filter;
  onChange: (filter: Filter) => void;
  counts: Record<Filter, number>;
}

const ITEMS: { key: Filter; label: string; icon: typeof Boxes }[] = [
  { key: "all", label: "全部项目", icon: Boxes },
  { key: "running", label: "运行中", icon: Activity },
  { key: "stopped", label: "已停止", icon: CircleStop },
];

export default function ProjectFilters({ filter, onChange, counts }: Props) {
  return (
    <aside className="sidebar">
      <div className="side-header">
        <span className="side-title">项目</span>
        <span className="side-total">{counts.all}</span>
      </div>

      <nav className="nav">
        {ITEMS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            className={`nav-item${filter === key ? " active" : ""}`}
            onClick={() => onChange(key)}
          >
            <Icon size={15} strokeWidth={1.9} />
            <span>{label}</span>
            <span className="nav-count">{counts[key]}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <span>版本 0.1.0</span>
        <span className="foot-hint">拖入即扫描</span>
      </div>
    </aside>
  );
}

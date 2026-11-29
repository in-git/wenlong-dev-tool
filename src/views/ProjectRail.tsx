import { FolderKanban, Plus, Wrench, type LucideIcon } from "lucide-react";
import Tip from "../components/Tip";

export type ModuleKey = "projects";

interface ModuleItem {
  key: ModuleKey;
  label: string;
  icon: LucideIcon;
}

/** 模块清单：新增模块时在此追加，并在 App 中接入对应视图 */
const MODULES: ModuleItem[] = [
  { key: "projects", label: "项目管理", icon: FolderKanban },
];

interface Props {
  active: ModuleKey;
  onChange: (key: ModuleKey) => void;
}

export default function ProjectRail({ active, onChange }: Props) {
  return (
    <aside className="rail">
      <div className="rail-brand">
        <Wrench size={16} />
      </div>

      {MODULES.map(({ key, label, icon: Icon }) => (
        <Tip key={key} label={label} placement="right">
          <button
            className={`rail-item${active === key ? " active" : ""}`}
            onClick={() => onChange(key)}
            aria-label={label}
          >
            <Icon size={19} strokeWidth={1.8} />
          </button>
        </Tip>
      ))}

      <div className="rail-divider" />

      {/* 预留模块位：后续新增模块后替换为真实入口 */}
      <Tip label="更多模块（预留）" placement="right">
        <button
          className="rail-item is-disabled"
          aria-disabled="true"
          aria-label="更多模块（预留）"
          onClick={(event) => event.preventDefault()}
        >
          <Plus size={18} strokeWidth={1.8} />
        </button>
      </Tip>

      <div className="rail-spacer" />
    </aside>
  );
}

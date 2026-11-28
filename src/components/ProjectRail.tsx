import { FolderKanban, Wrench } from "lucide-react";
import Tip from "./Tip";

export default function ProjectRail() {
  return (
    <aside className="rail">
      <div className="rail-brand">
        <Wrench size={16} />
      </div>
      <Tip label="项目管理" placement="right">
        <button className="rail-item active" aria-label="项目管理">
          <FolderKanban size={19} strokeWidth={1.8} />
        </button>
      </Tip>
      <div className="rail-spacer" />
    </aside>
  );
}

import { memo, useCallback, type CSSProperties } from "react";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Folder, FolderPlus, Info, PanelLeftClose, Trash2 } from "lucide-react";
import Tip from "../../../components/Tip";
import { folderName, normalizePath } from "../../../kinds";

interface Props {
  roots: string[];
  rootCounts: Record<string, number>;
  selectedRoot: string | null;
  onSelectRoot: (root: string) => void;
  onOpenRoot: (root: string) => void;
  onRemoveRoot: (root: string) => void;
  onAddFolder: () => void;
  onReorderRoots: (roots: string[]) => void;
  onCollapse: () => void;
}

export default function ProjectFilters({
  roots,
  rootCounts,
  selectedRoot,
  onSelectRoot,
  onOpenRoot,
  onRemoveRoot,
  onAddFolder,
  onReorderRoots,
  onCollapse,
}: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const oldIndex = roots.indexOf(String(active.id));
      const newIndex = roots.indexOf(String(over.id));
      if (oldIndex < 0 || newIndex < 0) return;
      onReorderRoots(arrayMove(roots, oldIndex, newIndex));
    },
    [roots, onReorderRoots],
  );

  return (
    <aside className="sidebar">
      <div className="side-header side-section">
        <span className="side-title">文件夹</span>
        <div className="side-header-actions">
          <Tip label="添加文件夹" placement="right">
            <button className="side-add" onClick={onAddFolder} aria-label="添加文件夹">
              <FolderPlus size={14} />
            </button>
          </Tip>
          <Tip label="收起侧边栏" placement="right">
            <button className="side-add" onClick={onCollapse} aria-label="收起侧边栏">
              <PanelLeftClose size={14} />
            </button>
          </Tip>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={roots} strategy={verticalListSortingStrategy}>
          <nav className="nav side-folders">
            {roots.map((root) => (
              <SortableFolder
                key={root}
                root={root}
                active={selectedRoot === root}
                count={rootCounts[normalizePath(root).toLowerCase()] ?? 0}
                onSelect={() => onSelectRoot(root)}
                onOpen={() => onOpenRoot(root)}
                onRemove={() => onRemoveRoot(root)}
              />
            ))}
          </nav>
        </SortableContext>
      </DndContext>

      <div className="sidebar-footer">
        <span>版本 0.1.0</span>
      </div>
    </aside>
  );
}

const SortableFolder = memo(function SortableFolder({
  root,
  active,
  count,
  onSelect,
  onOpen,
  onRemove,
}: {
  root: string;
  active: boolean;
  count: number;
  onSelect: () => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: root });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      className={`nav-folder${active ? " active" : ""}`}
      style={style}
      {...attributes}
      {...listeners}
    >
      <button className={`nav-item${active ? " active" : ""}`} onClick={onSelect} title={root}>
        <Folder size={15} strokeWidth={1.9} />
        <span className="nav-label">{folderName(root)}</span>
        <span className="nav-count">{count}</span>
      </button>
      <div className="nav-folder-actions">
        <Tip label="文件夹详情" placement="right">
          <button className="nav-mini" onClick={onOpen} aria-label="文件夹详情">
            <Info size={12} />
          </button>
        </Tip>
        <Tip label="移除文件夹" placement="right">
          <button className="nav-mini danger" onClick={onRemove} aria-label="移除文件夹">
            <Trash2 size={12} />
          </button>
        </Tip>
      </div>
    </div>
  );
});

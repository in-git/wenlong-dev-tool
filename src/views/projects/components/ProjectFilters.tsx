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
import { Folder, FolderPlus, Info, PanelLeftClose, Settings, Trash2 } from "lucide-react";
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
  onOpenSettings: () => void;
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
  onOpenSettings,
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
    <aside className="flex w-[228px] shrink-0 animate-sidebar-in flex-col border-r border-line bg-sidebar px-[10px] pb-2 pt-[10px] max-[1020px]:w-[200px]">
      <div className="flex h-9 items-center justify-between px-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">
          文件夹
        </span>
        <div className="flex items-center gap-[2px]">
          <Tip label="添加文件夹" placement="right">
            <button
              className="grid size-6 place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-3 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
              onClick={onAddFolder}
              aria-label="添加文件夹"
            >
              <FolderPlus size={14} />
            </button>
          </Tip>
          <Tip label="收起侧边栏" placement="right">
            <button
              className="grid size-6 place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-3 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
              onClick={onCollapse}
              aria-label="收起侧边栏"
            >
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
          <nav className="mt-[2px] flex min-h-0 flex-1 flex-col gap-[2px] overflow-y-auto pb-[2px] pr-[2px]">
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

      <div className="mt-auto flex items-center justify-between border-t border-line px-2 pb-[2px] pt-2 text-[11px] text-ink-3">
        <span>版本 0.1.0</span>
        <Tip label="设置" placement="right">
          <button
            className="grid size-6 place-items-center rounded-[6px] border-0 bg-transparent p-0 text-ink-3 transition-[background,color] duration-[120ms] hover:bg-hover hover:text-ink"
            onClick={onOpenSettings}
            aria-label="设置"
          >
            <Settings size={13} />
          </button>
        </Tip>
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
      className={`group/nav flex touch-none items-center rounded-[7px] transition-[background] duration-[120ms] ${
        active ? "bg-pill" : "hover:bg-hover"
      }`}
      style={style}
      {...attributes}
      {...listeners}
    >
      <button
        className={`flex h-[30px] min-w-0 flex-1 items-center gap-2 border-0 bg-transparent pl-2 pr-0 text-left text-[13px] ${
          active ? "font-medium text-ink" : "text-ink"
        }`}
        onClick={onSelect}
        title={root}
      >
        <Folder
          size={15}
          strokeWidth={1.9}
          className={`shrink-0 ${active ? "text-accent" : "text-ink-2"}`}
        />
        <span className="min-w-0 truncate">{folderName(root)}</span>
      </button>
      <div className="grid h-[30px] w-[52px] shrink-0 place-items-center">
        <span
          className={`col-start-1 row-start-1 justify-self-end pr-[6px] text-[11px] tabular-nums transition-opacity duration-[120ms] group-hover/nav:opacity-0 group-focus-within/nav:opacity-0 ${
            active ? "text-ink-2" : "text-ink-3"
          }`}
        >
          {count}
        </span>
        <div className="col-start-1 row-start-1 flex items-center gap-[2px] pr-1 opacity-0 transition-opacity duration-[120ms] group-hover/nav:opacity-100 group-focus-within/nav:opacity-100">
          <Tip label="文件夹详情" placement="right">
            <button
              className="grid size-[22px] place-items-center rounded-[5px] border-0 bg-transparent p-0 text-ink-3 hover:bg-hover hover:text-ink"
              onClick={onOpen}
              aria-label="文件夹详情"
            >
              <Info size={12} />
            </button>
          </Tip>
          <Tip label="移除文件夹" placement="right">
            <button
              className="grid size-[22px] place-items-center rounded-[5px] border-0 bg-transparent p-0 text-ink-3 hover:bg-hover hover:text-red"
              onClick={onRemove}
              aria-label="移除文件夹"
            >
              <Trash2 size={12} />
            </button>
          </Tip>
        </div>
      </div>
    </div>
  );
});

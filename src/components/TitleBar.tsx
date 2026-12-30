import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, X } from "lucide-react";
import logo from "../assets/logo.png";

export default function TitleBar() {
  const win = getCurrentWindow();

  return (
    <header
      className="z-30 flex h-[38px] shrink-0 items-center border-b border-line bg-titlebar px-3"
      data-tauri-drag-region
    >
      <div className="flex flex-1 items-center gap-2 text-left" data-tauri-drag-region>
        <img
          src={logo}
          alt=""
          className="size-[22px] select-none"
          draggable={false}
          data-tauri-drag-region
        />
        <span className="text-[13px] font-semibold tracking-[0.01em] text-ink-2">
          文龙项目管理器
        </span>
      </div>
      <div className="group flex w-[70px] justify-end gap-2">
        <button
          className="grid size-3 place-items-center rounded-full border-0 bg-[#febc2e] p-0 text-[rgba(0,0,0,0.55)] transition-[filter] duration-[120ms] active:brightness-85 [&_svg]:opacity-0 [&_svg]:transition-opacity group-hover:[&_svg]:opacity-100"
          onClick={() => void win.minimize()}
          aria-label="最小化"
        >
          <Minus size={8} strokeWidth={3.2} />
        </button>
        <button
          className="grid size-3 place-items-center rounded-full border-0 bg-[#ff5f57] p-0 text-[rgba(0,0,0,0.55)] transition-[filter] duration-[120ms] active:brightness-85 [&_svg]:opacity-0 [&_svg]:transition-opacity group-hover:[&_svg]:opacity-100"
          onClick={() => void win.close()}
          aria-label="关闭"
        >
          <X size={8} strokeWidth={3.2} />
        </button>
      </div>
    </header>
  );
}

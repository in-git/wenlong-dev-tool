import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, X } from "lucide-react";

export default function TitleBar() {
  const win = getCurrentWindow();

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="title" data-tauri-drag-region>
        文龙项目管理器
      </div>
      <div className="traffic">
        <button className="dot min" onClick={() => void win.minimize()} aria-label="最小化">
          <Minus size={8} strokeWidth={3.2} />
        </button>
        <button className="dot close" onClick={() => void win.close()} aria-label="关闭">
          <X size={8} strokeWidth={3.2} />
        </button>
      </div>
    </header>
  );
}

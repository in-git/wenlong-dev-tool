import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Moon, Plus, Sun, X } from "lucide-react";
import Tip from "./Tip";

interface Props {
  dark: boolean;
  onToggleTheme: () => void;
}

export default function TitleBar({ dark, onToggleTheme }: Props) {
  const win = getCurrentWindow();

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="traffic">
        <button className="dot close" onClick={() => void win.close()} aria-label="关闭">
          <X size={8} strokeWidth={3.2} />
        </button>
        <button className="dot min" onClick={() => void win.minimize()} aria-label="最小化">
          <Minus size={8} strokeWidth={3.2} />
        </button>
        <button className="dot max" onClick={() => void win.toggleMaximize()} aria-label="最大化">
          <Plus size={8} strokeWidth={3.2} />
        </button>
      </div>
      <div className="title" data-tauri-drag-region>
        文龙开发工具箱
      </div>
      <div className="titlebar-right">
        <Tip label="切换外观" placement="bottom">
          <button className="ghost-icon" onClick={onToggleTheme} aria-label="切换外观">
            {dark ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </Tip>
      </div>
    </header>
  );
}

import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import TitleBar from "./components/TitleBar";
import Toaster from "./components/ui/sonner";
import { TooltipProvider } from "./components/ui/tooltip";
import ClosePrompt from "./views/ClosePrompt";
import ProjectRail, { type ModuleKey } from "./views/ProjectRail";
import ProjectsView from "./views/projects/ProjectsView";

export default function App() {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("wl-theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [activeModule, setActiveModule] = useState<ModuleKey>("projects");
  const [closePrompt, setClosePrompt] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("wl-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        event.preventDefault();
        setClosePrompt(true);
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  return (
    <div className="app">
      <TooltipProvider delayDuration={150} skipDelayDuration={300}>
        <TitleBar dark={dark} onToggleTheme={() => setDark((value) => !value)} />

        <div className="body">
          <ProjectRail active={activeModule} onChange={setActiveModule} />
          {activeModule === "projects" ? <ProjectsView /> : null}
        </div>

        <ClosePrompt open={closePrompt} onClose={() => setClosePrompt(false)} />
      </TooltipProvider>

      <Toaster />
    </div>
  );
}

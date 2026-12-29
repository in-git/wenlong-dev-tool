import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import TitleBar from "./components/TitleBar";
import Toaster from "./components/ui/sonner";
import { TooltipProvider } from "./components/ui/tooltip";
import ClosePrompt from "./views/ClosePrompt";
import ProjectsView from "./views/projects/ProjectsView";

export default function App() {
  const dark = (() => {
    const saved = localStorage.getItem("wl-theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  })();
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
        <TitleBar />

        <div className="body">
          <ProjectsView />
        </div>

        <ClosePrompt open={closePrompt} onClose={() => setClosePrompt(false)} />
      </TooltipProvider>

      <Toaster />
    </div>
  );
}

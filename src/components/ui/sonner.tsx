import { Toaster as SonnerToaster } from "sonner";

export default function Toaster() {
  return (
    <SonnerToaster
      position="top-center"
      offset={48}
      duration={2200}
      visibleToasts={3}
      toastOptions={{
        classNames: {
          toast:
            "!font-sans !rounded-[10px] !border-[0.5px] !border-line !bg-surface !p-[10px_12px] !text-[12.5px] !text-ink !shadow-lift [&_[data-icon]]:text-accent [&[data-type=success]_[data-icon]]:text-green [&[data-type=error]_[data-icon]]:text-red",
        },
      }}
    />
  );
}

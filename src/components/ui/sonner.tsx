import { Toaster as SonnerToaster } from "sonner";

export default function Toaster() {
  return (
    <SonnerToaster
      position="top-center"
      offset={48}
      duration={2200}
      visibleToasts={3}
      toastOptions={{ classNames: { toast: "app-toast" } }}
    />
  );
}

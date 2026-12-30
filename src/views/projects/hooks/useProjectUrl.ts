import { useEffect, useState } from "react";
import { getProjectShareUrl, getProjectUrl } from "../../../api";

export function useProjectUrl(port?: number | null, basePath?: string | null) {
  const [url, setUrl] = useState(port ? `http://localhost:${port}${basePath ?? ""}` : "");

  useEffect(() => {
    if (!port) {
      setUrl("");
      return;
    }
    let active = true;
    setUrl(`http://localhost:${port}${basePath ?? ""}`);
    getProjectUrl(port, basePath).then((value) => {
      if (active) setUrl(value);
    });
    return () => {
      active = false;
    };
  }, [port, basePath]);

  return url;
}

export function useProjectShareUrl(port?: number | null, basePath?: string | null) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!port) {
      setUrl(null);
      return;
    }
    let active = true;
    setUrl(null);
    getProjectShareUrl(port, basePath).then((value) => {
      if (active) setUrl(value);
    });
    return () => {
      active = false;
    };
  }, [port, basePath]);

  return url;
}

import { useEffect, useState } from "react";
import { getProjectUrl } from "../../../api";

export function useProjectUrl(port?: number | null) {
  const [url, setUrl] = useState(port ? `http://localhost:${port}` : "");

  useEffect(() => {
    if (!port) {
      setUrl("");
      return;
    }
    let active = true;
    setUrl(`http://localhost:${port}`);
    getProjectUrl(port).then((value) => {
      if (active) setUrl(value);
    });
    return () => {
      active = false;
    };
  }, [port]);

  return url;
}

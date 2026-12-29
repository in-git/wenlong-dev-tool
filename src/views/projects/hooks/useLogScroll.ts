import { useCallback, useLayoutEffect, useRef } from "react";
import type { LogLine } from "../../../types";

export function useLogScroll(
  logs: LogLine[],
  autoScroll: boolean,
  loadMore: () => Promise<number>,
) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const loading = useRef(false);
  const pendingHeight = useRef<number | null>(null);
  const lastCount = useRef(0);
  const autoScrollRef = useRef(autoScroll);
  autoScrollRef.current = autoScroll;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (pendingHeight.current !== null) {
      el.scrollTop += el.scrollHeight - pendingHeight.current;
      pendingHeight.current = null;
      loading.current = false;
      lastCount.current = logs.length;
      return;
    }
    if (logs.length === lastCount.current) return;
    lastCount.current = logs.length;
    if (stick.current && autoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    if (el.scrollTop > 24 || loading.current) return;
    loading.current = true;
    const before = el.scrollHeight;
    void loadMore().then((added) => {
      if (added > 0) {
        pendingHeight.current = before;
        window.setTimeout(() => {
          pendingHeight.current = null;
          loading.current = false;
        }, 400);
      } else {
        loading.current = false;
      }
    });
  }, [loadMore]);

  return { ref, onScroll };
}

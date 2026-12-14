import { useEffect, useRef } from "react";

// Calls `fn` every `ms` milliseconds while the browser tab is visible, and once when the tab becomes visible again.
// This is what makes lists refresh by themselves when other users change data.
export function usePolling(fn, ms = 20000) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const tick = () => { if (!document.hidden) ref.current(); };
    const id = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [ms]);
}

"use client";

import { useEffect, useRef, useState } from "react";

// Holds the CSS animations inside (via a data-waiting attribute) until the block scrolls into view,
// so a story further down the page plays when it is seen, not while the visitor reads the top.
// Without JS the attribute is never set and the animations simply run on load.
export default function PlayWhenVisible({ className = "", children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"unknown" | "waiting" | "playing">("unknown");

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setState("playing");
          observer.disconnect();
        } else {
          setState((s) => (s === "unknown" ? "waiting" : s));
        }
      },
      { threshold: 0.3 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={className} data-waiting={state === "waiting" ? "" : undefined}>
      {children}
    </div>
  );
}

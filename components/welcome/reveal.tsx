"use client";

import { type ReactNode, useEffect, useRef } from "react";

/** Decorative illustration that plays its `welcome-reveal-*` children once, when scrolled into view.
 * The finished state is the default: it stays without scripting, with reduced
 * motion, and when the illustration is visible or scrolled past at load. The attribute
 * is written directly because only CSS reads it.
 * @param props Container classes and the illustration.
 * @returns A container hidden from assistive technology.
 * @example <Reveal className="border"><span className="welcome-reveal-tick" /></Reveal>
 */
export function Reveal({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!element.dataset.reveal) {
          if (entry.boundingClientRect.top < window.innerHeight)
            observer.disconnect();
          else element.dataset.reveal = "pending";
        } else if (entry.intersectionRatio >= 0.5) {
          element.dataset.reveal = "play";
          observer.disconnect();
        }
      },
      // Wait until the reader reaches the step, not its first visible edge.
      { rootMargin: "0px 0px -25% 0px", threshold: [0, 0.5] },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      delete element.dataset.reveal;
    };
  }, []);

  return (
    <div ref={container} className={className} aria-hidden="true">
      {children}
    </div>
  );
}

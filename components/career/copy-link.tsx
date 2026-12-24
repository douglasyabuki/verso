"use client";

import { Copy, CopyCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Absolute public URL for a release path.
 * @param path Route path from `RELEASE_ROUTES`.
 * @returns {string} URL on the current origin.
 * @example publicUrl(RELEASE_ROUTES.shared(token))
 */
export function publicUrl(path: string): string {
  return typeof window === "undefined"
    ? path
    : new URL(path, window.location.origin).toString();
}

/** Copy a public URL from an icon that gains a check, with a prompt to copy it manually on failure.
 * In a wrapping row the failure note takes its own line.
 */
export function CopyLinkButton({ url }: { url: string }) {
  const [feedback, setFeedback] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (feedback !== "copied") return;
    const timer = setTimeout(() => setFeedback(null), 2000);
    return () => clearTimeout(timer);
  }, [feedback]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("copied");
    } catch {
      setFeedback("failed");
    }
  };
  const copied = feedback === "copied";
  const label = copied ? "Copied" : "Copy link";
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          // Stay open after a click so the tooltip can confirm the copy.
          closeOnClick={false}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              aria-label={label}
              onClick={() => void copy()}
            />
          }
        >
          {copied ? (
            <CopyCheck aria-hidden="true" className="text-success-foreground" />
          ) : (
            <Copy aria-hidden="true" />
          )}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <span
        role="status"
        className={
          feedback === "failed"
            ? "basis-full text-sm text-muted-foreground"
            : "sr-only"
        }
      >
        {feedback === "failed"
          ? "Clipboard unavailable. Copy the link manually."
          : copied && "Copied"}
      </span>
    </>
  );
}

/** Show a public URL on one line with its copy button.
 * The link opens the PDF; a long URL is cut off visually and shown in full on hover.
 * @param props Route path from `RELEASE_ROUTES`.
 * @returns {JSX.Element} A bordered field that keeps its size after copying.
 * @example <PublicLink path={RELEASE_ROUTES.shared(token)} />
 */
export function PublicLink({ path }: { path: string }) {
  const url = publicUrl(path);
  return (
    <div className="relative flex min-w-0 flex-wrap items-center gap-2 rounded-lg border p-1 ps-3 text-sm">
      <a
        className="min-w-0 flex-1 truncate underline"
        href={path}
        title={url}
        target="_blank"
        rel="noreferrer"
      >
        {url}
      </a>
      <CopyLinkButton url={url} />
    </div>
  );
}

"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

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

/** Copy a public URL with feedback and a prompt to copy it manually on failure. */
export function CopyLinkButton({
  url,
  label,
  primary = false,
}: {
  url: string;
  label: string;
  primary?: boolean;
}) {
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
  return (
    <>
      <Button
        variant={primary ? "default" : "outline"}
        size={primary ? "default" : "sm"}
        onClick={() => void copy()}
      >
        {feedback === "copied" ? (
          <Check aria-hidden="true" data-icon="inline-start" />
        ) : (
          <Copy aria-hidden="true" data-icon="inline-start" />
        )}
        {feedback === "copied" ? "Copied" : label}
      </Button>
      {feedback === "failed" && (
        <p role="status" className="text-sm text-muted-foreground">
          {primary
            ? "Clipboard unavailable. Copy the URL above."
            : "Clipboard unavailable."}
        </p>
      )}
    </>
  );
}

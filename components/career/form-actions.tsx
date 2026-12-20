import { cn } from "cn";
import type { ReactNode } from "react";

import { CardFooter } from "@/components/ui/card";

/** Save and Cancel for one editing scope, with its status and the reason its last Save failed.
 * Sticky actions need a scroll area that sets `--scroll-inset` to its padding, and a
 * `CardBody` around them when their card has a header.
 * @param props Action buttons, the scope's status text and error, and whether the actions stay on screen while the form scrolls.
 * @returns A card footer; it rests at the end of its form and never leaves its container.
 * @example <FormActions sticky status="No unsaved changes"><Button>Save</Button></FormActions>
 */
export function FormActions({
  sticky = false,
  status,
  error,
  className,
  children,
}: {
  sticky?: boolean;
  status?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <CardFooter
      data-sticky-actions={sticky ? "" : undefined}
      className={cn(
        // Opaque, so fields do not show through; the card clips the square corners.
        sticky &&
          "z-10 rounded-none bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] tall:sticky tall:bottom-[calc(var(--scroll-inset,0px)*-1)]",
        className,
      )}
    >
      {error && (
        <p
          role="alert"
          className="max-h-24 w-full overflow-y-auto text-sm wrap-anywhere whitespace-pre-wrap text-destructive"
        >
          {error}
        </p>
      )}
      {status !== undefined && (
        <span
          role="status"
          className="min-w-0 flex-1 basis-24 text-xs text-muted-foreground"
        >
          {status}
        </span>
      )}
      {children}
    </CardFooter>
  );
}

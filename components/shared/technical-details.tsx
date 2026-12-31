import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DisclosureChevron,
  DisclosureGuide,
  DisclosureLabel,
  disclosureTriggerClassName,
} from "@/components/ui/disclosure";

/** Diagnostic output inside an error message, closed until the reader asks for it.
 * @param props Compiler log, and an optional label or text shown above the log.
 * @returns A disclosure with the log in its own scroll area.
 * @example <TechnicalDetails log={failure.log} />
 */
export function TechnicalDetails({
  label = "Technical details",
  log,
  children,
}: {
  label?: string;
  log?: string;
  children?: ReactNode;
}) {
  return (
    <Collapsible className="min-w-0">
      <CollapsibleTrigger
        render={<Button size="sm" variant="ghost" />}
        className={disclosureTriggerClassName}
      >
        <DisclosureChevron />
        <DisclosureLabel>{label}</DisclosureLabel>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <DisclosureGuide className="flex flex-col gap-2">
          {children}
          {log && (
            <pre className="max-h-40 overflow-auto text-xs whitespace-pre-wrap">
              {log}
            </pre>
          )}
        </DisclosureGuide>
      </CollapsibleContent>
    </Collapsible>
  );
}

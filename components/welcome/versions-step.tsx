"use client";

import { cn } from "cn";
import { type ReactNode, useId, useState } from "react";

import {
  DisclosureChevron,
  disclosureChevronTriggerClassName,
} from "@/components/ui/disclosure";

import { Reveal } from "./reveal";
import { VersionsExample, type VersionsView } from "./versions-example";

const capabilities: { view: VersionsView; title: string; text: string }[] = [
  {
    view: "notes",
    title: "Remember the application",
    text: "Add a private title and notes with the role and date used.",
  },
  {
    view: "compare",
    title: "See what changed",
    text: "Compare it with your current resume, in content and PDF.",
  },
  {
    view: "share",
    title: "Share one exact PDF",
    text: "With an account, share a public link and stop it anytime.",
  },
];

/** Final workflow step: choosing a capability opens its sentence and its illustration.
 * One capability is always open. Every sentence shows when scripting is unavailable.
 * @param props Step introduction and closing note, with the workflow's column and window styles.
 * @returns The step's copy and illustration as two grid items.
 * @example <VersionsStep intro={<h3>Keep what you sent.</h3>} {...styles} />
 */
export function VersionsStep({
  number,
  intro,
  footer,
  header,
  copyClassName,
  windowClassName,
}: {
  number: ReactNode;
  intro: ReactNode;
  footer: ReactNode;
  header: ReactNode;
  copyClassName: string;
  windowClassName: string;
}) {
  const [view, setView] = useState<VersionsView>("notes");
  const id = useId();

  return (
    <>
      <div className={copyClassName}>
        {number}
        <div>
          {intro}
          <div className="mt-5 max-w-[50ch] border-t">
            {capabilities.map(({ view: item, title, text }) => {
              const open = view === item;
              return (
                <div key={item} className="border-b">
                  <h4>
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`${id}-${item}`}
                      aria-disabled={open}
                      onClick={() => setView(item)}
                      className={cn(
                        disclosureChevronTriggerClassName,
                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-md text-start font-medium outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none",
                        !open &&
                          "cursor-pointer text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {title}
                      <DisclosureChevron />
                    </button>
                  </h4>
                  <div
                    id={`${id}-${item}`}
                    className={cn(
                      "welcome-capability grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-out motion-reduce:transition-none",
                      open
                        ? "grid-rows-[1fr]"
                        : "invisible grid-rows-[0fr] opacity-0",
                    )}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <p className="pb-3 leading-[1.55] text-pretty text-muted-foreground">
                        {text}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {footer}
        </div>
      </div>
      <Reveal className={windowClassName}>
        {header}
        <VersionsExample view={view} />
      </Reveal>
    </>
  );
}

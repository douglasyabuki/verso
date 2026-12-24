import { cn } from "cn";
import { Copy, FileDiff, Globe, Lock, StickyNote } from "lucide-react";

import { Badge } from "@/components/ui/badge";

export type VersionsView = "notes" | "compare" | "share";

const meta = "text-xs text-muted-foreground tabular-nums";
const noteLabel =
  "ms-auto flex items-center gap-1 text-xs font-medium [&_svg]:size-3 [&_svg]:shrink-0";
const row = "mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1";

const comparison = [
  { label: "Harbor Labs application", changed: "three", delay: "" },
  {
    label: "Current saved resume",
    changed: "five",
    delay: "[--reveal-delay:900ms]",
  },
];

function Notes() {
  return (
    <ul className="px-3.5">
      <li className="py-3.5">
        <p className="font-medium">Harbor Labs application</p>
        <div className={row}>
          <span className={meta}>Captured Dec 8, 2026</span>
          <span className={noteLabel}>
            <StickyNote />1 note
          </span>
        </div>
        <div className="mt-2.5 rounded-[6px] bg-accent px-2.5 py-2">
          <p className="font-medium">Harbor Labs · Frontend Engineer</p>
          <p className="mt-0.5">Referred by a former teammate.</p>
          <p className={`${meta} mt-1`}>Used on Dec 9, 2026</p>
        </div>
      </li>
      <li className="border-t py-3.5">
        <p className="font-medium">Before the rewrite</p>
        <div className={row}>
          <span className={meta}>Captured Nov 21, 2026</span>
          <span className={noteLabel}>
            <StickyNote />
            Add note
          </span>
        </div>
      </li>
    </ul>
  );
}

function Compare({ active }: { active: boolean }) {
  return (
    <div className="p-3.5">
      <p className="flex items-center gap-1.5 font-medium">
        <FileDiff className="size-3.5 text-primary" />
        Compare
        <span className="ms-auto text-xs font-normal text-muted-foreground">
          Wording changed
        </span>
      </p>
      <div className="mt-3 grid gap-2.5">
        {comparison.map(({ label, changed, delay }) => (
          <div
            key={label}
            className="rounded-[6px] border border-s-2 border-s-primary bg-muted/50 px-3 py-2.5"
          >
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1">
              Led a component library used by{" "}
              <mark
                className={cn(
                  "bg-background text-foreground underline decoration-muted-foreground underline-offset-2",
                  // Adding the class replays the highlight each time the view opens.
                  active && "welcome-reveal-mark",
                  delay,
                )}
              >
                {changed}
              </mark>{" "}
              teams.
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Share() {
  return (
    <ul className="px-3.5">
      <li className="py-3.5">
        <p className="font-medium">Harbor Labs application</p>
        <div className={row}>
          <Badge variant="outline">
            <Globe data-icon="inline-start" />
            Shared
          </Badge>
          <span className={meta}>3 views</span>
        </div>
        <div className="mt-2.5 flex items-center gap-2 rounded-[6px] border border-input bg-card px-2.5 py-2">
          <span className="min-w-0 truncate text-muted-foreground">
            /pdf/v/harbor-labs-example
          </span>
          <span className="ms-auto flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
            <Copy className="size-3" />
            Copy link
          </span>
        </div>
      </li>
      <li className="border-t py-3.5">
        <p className="font-medium">Before the rewrite</p>
        <div className={row}>
          <Badge variant="outline">
            <Lock data-icon="inline-start" />
            Private
          </Badge>
        </div>
      </li>
    </ul>
  );
}

/** Fictional illustration of one version capability, drawn with the labels the workspace uses.
 * All views share one grid cell, so switching never changes the height.
 * The caller hides it from assistive technology.
 * @param props The view to show.
 * @returns The three stacked views with only the chosen one visible.
 * @example <VersionsExample view="compare" />
 */
export function VersionsExample({ view }: { view: VersionsView }) {
  const layer = (id: VersionsView) =>
    cn(
      "col-start-1 row-start-1 min-w-0 transition-[opacity,visibility] duration-200 motion-reduce:transition-none",
      view !== id && "invisible opacity-0",
    );
  return (
    <div className="grid grid-cols-1">
      <div className={layer("notes")}>
        <Notes />
      </div>
      <div className={layer("compare")}>
        <Compare active={view === "compare"} />
      </div>
      <div className={layer("share")}>
        <Share />
      </div>
    </div>
  );
}

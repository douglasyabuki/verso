import { cn } from "cn";
import type { ReactNode } from "react";

import { FeaturePoints } from "./feature-points";
import {
  sectionIntro,
  sectionText,
  sectionTitle,
  twoColumnSection,
} from "./section-styles";

const line = "flex flex-wrap justify-between gap-x-3 *:last:ms-auto";

/** One entry on a cropped sheet, in the fixed paper colors of the page's other documents. */
function EntrySheet({
  arrangement,
  children,
}: {
  arrangement: string;
  children: ReactNode;
}) {
  return (
    <figure className="grid gap-2">
      <figcaption className="text-xs font-medium text-muted-foreground">
        {arrangement}
      </figcaption>
      <div className="border border-(--paper-rule) bg-(--paper) px-[clamp(12px,1.9vw,28px)] py-[clamp(14px,1.8vw,22px)] text-[0.8125rem]/[1.45] text-(--paper-ink) shadow-(--welcome-shadow)">
        <p className="mb-1.5 border-b border-(--paper-rule) pb-0.5 font-bold text-(--paper-teal) uppercase">
          Experience
        </p>
        {children}
        <ul className="mt-1 list-disc ps-4">
          <li>Cut dashboard load time by 35%.</li>
          <li>Led a component library used by three teams.</li>
        </ul>
      </div>
    </figure>
  );
}

/** Layout section: one fictional entry printed in two real arrangements.
 * The field order follows Standard and Company first in `lib/career/entry-layout.ts`.
 * @returns The section with its copy first in reading order.
 * @example <LayoutSection />
 */
export function LayoutSection() {
  return (
    <section
      className={cn(
        twoColumnSection,
        "scroll-mt-4 items-center py-[clamp(55px,8vw,108px)] min-[761px]:grid-cols-2",
      )}
      id="layout"
      aria-labelledby="layout-title"
    >
      <div className="min-[761px]:order-last">
        <div className={sectionIntro}>
          <p className="welcome-kicker text-primary">Layout</p>
          <h2 className={sectionTitle} id="layout-title">
            Same facts. Your layout.
          </h2>
          <p className={sectionText}>
            Adjust type, color, spacing, and dates for each resume, and preview
            the draft as you work.
          </p>
        </div>
        <FeaturePoints
          points={[
            {
              title: "Arrange each entry",
              text: "Lead with the company or the role, and choose what shares a line.",
            },
            {
              title: "Control page breaks",
              text: "Keep an entry or a whole section together when it fits on one page.",
            },
            {
              title: "Reuse a look",
              text: "Save a layout as a preset and apply it to other resumes.",
            },
          ]}
        />
      </div>
      <div
        className="grid gap-5 rounded-[12px] border bg-(--welcome-desk) p-[clamp(14px,2.5vw,36px)]"
        aria-hidden="true"
      >
        <EntrySheet arrangement="Standard">
          <p className="font-bold">Frontend Engineer</p>
          <p className="font-bold text-(--paper-muted)">Northstar Studio</p>
          <p>Lisbon · 2023 – Present</p>
        </EntrySheet>
        <EntrySheet arrangement="Company first">
          <p className={line}>
            <span className="font-bold">Northstar Studio</span>
            <span>Lisbon</span>
          </p>
          <p className={line}>
            <span className="font-bold text-(--paper-muted)">
              Frontend Engineer
            </span>
            <span>2023 – Present</span>
          </p>
        </EntrySheet>
      </div>
    </section>
  );
}

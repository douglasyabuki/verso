import { expect, it } from "vitest";

import { setSectionKeep } from "@/lib/career/entry-layout";
import { resumeLayoutSchema } from "@/lib/career/model";
import { prepareResumeReview } from "@/lib/career/resume-review";
import { reviewLayoutReference } from "@/lib/career/review-template";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";

const scoped: string[] = [
  "pageBreaks",
  "arrangements",
  "fieldStyle",
  "fieldColor",
  "fieldWeight",
  "linkIcons",
  "linkArrangement",
  "linkGap",
];

it("describes exactly every setting a review can change and agrees with saved layout validation", () => {
  const { resume, document } = resumeReviewWorkspace();
  resume.layout.entryLayouts = setSectionKeep(
    undefined,
    "experience",
    "entries",
  );
  const { layout } = prepareResumeReview(document, resume.id, 1)!;
  const keys = reviewLayoutReference.map(({ key }) => key);
  expect(new Set(keys).size).toBe(keys.length);
  // Every stored setting is offered, except the ones a review cannot change.
  expect(new Set(keys)).toEqual(
    new Set([
      ...Object.keys(resumeLayoutSchema.shape).filter(
        (key) =>
          ![
            "defaults",
            "entryLayouts",
            "phoneWhatsApp",
            "contactRowSizes",
          ].includes(key),
      ),
      ...scoped,
    ]),
  );
  // A label that repeats its key means the editor has no name for it.
  expect(
    reviewLayoutReference.filter(({ key, label }) => key === label),
  ).toEqual([]);
  expect(layout.pageBreaks.map(({ value }) => value)).toEqual([
    "entries",
    "automatic",
    "automatic",
  ]);
  for (const control of reviewLayoutReference) {
    if (scoped.includes(control.key)) continue;
    if ("choices" in control) {
      for (const value of Object.keys(control.choices))
        expect(
          resumeLayoutSchema.safeParse({
            ...resume.layout,
            [control.key]: value,
          }).success,
        ).toBe(true);
    }
    if (!("unit" in control)) continue;
    for (const value of [control.min, control.max])
      expect(
        resumeLayoutSchema.safeParse({ ...resume.layout, [control.key]: value })
          .success,
        control.key,
      ).toBe(true);
    for (const value of [
      control.min - control.increment,
      control.max + control.increment,
    ])
      expect(
        resumeLayoutSchema.safeParse({ ...resume.layout, [control.key]: value })
          .success,
        control.key,
      ).toBe(false);
  }
  expect(reviewLayoutReference).toContainEqual(
    expect.objectContaining({
      key: "entryGap",
      unit: "pt",
      auto: expect.objectContaining({ value: "template-default" }),
    }),
  );
  expect(reviewLayoutReference).toContainEqual(
    expect.objectContaining({
      key: "fontSize",
      group: "Text",
      unit: "pt",
      increment: 0.5,
    }),
  );
  expect(reviewLayoutReference).toContainEqual(
    expect.objectContaining({
      key: "targetPages",
      unit: "pages",
      description: expect.stringMatching(/warning threshold/i),
    }),
  );
});

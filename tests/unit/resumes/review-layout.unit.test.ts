import { expect, it } from "vitest";

import { setSectionKeep } from "@/lib/career/entry-layout";
import { resumeLayoutSchema } from "@/lib/career/model";
import { prepareResumeReview } from "@/lib/career/resume-review";
import { reviewLayoutReference } from "@/lib/career/review-layout";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";

it("describes exactly the controls exercised in the handoff and agrees with saved layout validation", () => {
  const { resume, document } = resumeReviewWorkspace();
  resume.layout.entryLayouts = setSectionKeep(
    undefined,
    "experience",
    "entries",
  );
  const { layout } = prepareResumeReview(document, resume.id, 1)!;
  expect(reviewLayoutReference.map(({ key, label }) => [key, label])).toEqual([
    ["paper", "Paper"],
    ["marginTop", "Top margin"],
    ["marginBottom", "Bottom margin"],
    ["marginLeft", "Left margin"],
    ["marginRight", "Right margin"],
    ["targetPages", "Page warning threshold"],
    ["font", "Font family"],
    ["fontSize", "Text size"],
    ["lineHeight", "Line height"],
    ["sectionGap", "Section spacing"],
    ["entryGap", "Entry spacing"],
    ["dateFormat", "Date format"],
    ["pageBreaks", "Page breaks"],
    ["arrangements", "Arrangement"],
  ]);
  expect(layout.pageBreaks.map(({ value }) => value)).toEqual([
    "entries",
    "automatic",
    "automatic",
  ]);
  for (const control of reviewLayoutReference) {
    if ("choices" in control && control.key !== "pageBreaks") {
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

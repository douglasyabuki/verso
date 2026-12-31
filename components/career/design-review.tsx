import { ArrowRight, Check, CircleQuestionMark } from "lucide-react";
import { useId } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import type { DesignReview } from "@/lib/career/review-proposal";
import {
  DESIGN_DIMENSIONS,
  type DesignDimension,
} from "@/types-and-constants/resume-review";

const verdicts = {
  keep: { label: "Works well", icon: Check, variant: "success" },
  improve: { label: "Can improve", icon: ArrowRight, variant: "attention" },
  unsure: { label: "Unsure", icon: CircleQuestionMark, variant: "outline" },
} as const;

const findings = {
  problem: "Problem",
  preference: "Preference",
  "needs-check": "Needs a visual check",
} as const;

const dimensionLabel = (id?: DesignDimension) =>
  DESIGN_DIMENSIONS.find((dimension) => dimension.id === id)?.label;

/** Show what the agent thinks of the design, apart from the edits it proposes.
 * @param props Readable parts of the assessment.
 * @returns Summary, one item per design dimension, ideas Verso cannot apply, and a checklist.
 * @example <DesignReviewPanel design={proposal.design} />
 */
export function DesignReviewPanel({ design }: { design: DesignReview }) {
  const id = useId();
  const { summary, dimensions, recommendations, checklist, unreadable } =
    design;
  const missing = DESIGN_DIMENSIONS.filter(
    (dimension) =>
      !dimensions.some((assessed) => assessed.dimension === dimension.id),
  );
  return (
    <>
      <p className="text-muted-foreground">
        Your AI’s opinion of the design. Nothing here changes your resume. The
        changes you can stage are in Layout.
      </p>
      {unreadable > 0 && (
        <Alert variant="attention">
          <AlertDescription>
            {unreadable === 1
              ? "One part of the assessment could not be read."
              : `${unreadable} parts of the assessment could not be read.`}{" "}
            Suggestions in the other tabs are not affected.
          </AlertDescription>
        </Alert>
      )}
      {summary && (
        <p className="wrap-anywhere whitespace-pre-wrap">{summary}</p>
      )}
      <section
        aria-labelledby={`${id}-dimensions`}
        className="flex flex-col gap-3"
      >
        <h3 id={`${id}-dimensions`} className="font-medium">
          Assessment
        </h3>
        <ul className="flex flex-col divide-y rounded-lg border">
          {DESIGN_DIMENSIONS.flatMap(({ id: key, label }) => {
            const assessed = dimensions.find(
              ({ dimension }) => dimension === key,
            );
            if (!assessed) return [];
            const verdict = verdicts[assessed.verdict];
            return [
              <li key={key} className="flex flex-col gap-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-medium">{label}</h4>
                  <Badge variant={verdict.variant}>
                    <verdict.icon aria-hidden="true" data-icon="inline-start" />
                    {verdict.label}
                  </Badge>
                </div>
                <p className="wrap-anywhere whitespace-pre-wrap">
                  {assessed.observation}
                </p>
                {assessed.findings.length > 0 && (
                  <ul className="flex flex-col gap-1 text-muted-foreground">
                    {assessed.findings.map(({ type, text }, index) => (
                      <li key={index} className="wrap-anywhere">
                        <span className="font-medium">{findings[type]}</span> ·{" "}
                        {text}
                      </li>
                    ))}
                  </ul>
                )}
              </li>,
            ];
          })}
          {missing.length > 0 && (
            <li className="p-3 text-muted-foreground">
              <span className="font-medium">Not assessed</span> ·{" "}
              {missing.map(({ label }) => label).join(", ")}
            </li>
          )}
        </ul>
      </section>
      {recommendations.length > 0 && (
        <section
          aria-labelledby={`${id}-unavailable`}
          className="flex flex-col gap-3"
        >
          <h3 id={`${id}-unavailable`} className="font-medium">
            Not available in Verso
          </h3>
          <ul className="flex flex-col gap-2">
            {recommendations.map((item, index) => (
              <li
                key={index}
                className="flex flex-col gap-1 rounded-lg border p-3 wrap-anywhere"
              >
                {(item.location || item.dimension) && (
                  <p className="text-xs text-muted-foreground">
                    {[dimensionLabel(item.dimension), item.location]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                {item.problem && <p>{item.problem}</p>}
                <p>{item.suggestion}</p>
                {item.reason && (
                  <p className="text-muted-foreground">
                    <span className="font-medium">Why</span> · {item.reason}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {checklist.length > 0 && (
        <section
          aria-labelledby={`${id}-checklist`}
          className="flex flex-col gap-3"
        >
          <h3 id={`${id}-checklist`} className="font-medium">
            Check in the final PDF
          </h3>
          <ul className="list-disc ps-5">
            {checklist.map((item, index) => (
              <li key={index} className="wrap-anywhere">
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

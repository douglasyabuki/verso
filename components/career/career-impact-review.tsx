"use client";

import { Check, CircleAlert, FileX2 } from "lucide-react";
import { useId } from "react";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import type {
  CareerImpact,
  CareerStateChange,
  ImpactItem,
  ResumeImpact,
} from "@/lib/career/career-impact";
import { type RichText, wordingSpans, wordingText } from "@/lib/career/wording";

export function WordingValue({ value }: { value: RichText }) {
  if (!wordingText(value) && !wordingSpans(value).some(({ href }) => href))
    return <em>Blank</em>;
  return wordingSpans(value).map(({ text, emphasis, bold, href }, index) => {
    const content = bold ? <strong>{text}</strong> : text;
    return (
      <span key={index}>
        {emphasis ? <em>{content}</em> : content}
        {href && <> ({href})</>}
      </span>
    );
  });
}

/** Show each distinct printed value, with a count when it prints more than once. */
function Printed({ values }: { values: RichText[] }) {
  if (!values.length) return <em>Not printed</em>;
  const groups: { value: RichText; count: number }[] = [];
  for (const value of values) {
    const same = groups.find(
      (group) => JSON.stringify(group.value) === JSON.stringify(value),
    );
    if (same) same.count++;
    else groups.push({ value, count: 1 });
  }
  return groups.map(({ value, count }, index) => (
    <span key={index}>
      {index > 0 && ", "}
      <WordingValue value={value} />
      {count > 1 && ` (printed ${count} times)`}
    </span>
  ));
}

function ImpactLine({ item }: { item: ImpactItem }) {
  if (item.kind === "appearance")
    return <li>An icon or another visual detail changes.</li>;
  const names = {
    text: "Printed text",
    destination: "Link destination",
    override: "Kept by this resume’s override",
    issue:
      item.kind === "issue" && item.resolved
        ? "Resolved PDF issue"
        : "New PDF issue",
  };
  return (
    <li>
      <span className="font-medium">{names[item.kind]}</span> · {item.label}:{" "}
      {item.kind === "override" ? (
        <WordingValue value={item.value} />
      ) : item.kind === "issue" ? (
        item.message
      ) : (
        <>
          <Printed values={item.before} /> → <Printed values={item.after} />
        </>
      )}
    </li>
  );
}

function ReadinessBadge({ ready }: { ready: ResumeImpact["ready"] }) {
  if (ready.before && ready.after) return null;
  const Icon = ready.after ? Check : ready.before ? FileX2 : CircleAlert;
  return (
    <Badge variant={ready.after ? "outline" : "destructive"}>
      <Icon aria-hidden="true" data-icon="inline-start" />
      {ready.after
        ? "PDF becomes ready"
        : ready.before
          ? "PDF will be blocked"
          : "PDF stays blocked"}
    </Badge>
  );
}

/** List what a shared edit changes in each resume.
 * @param props Affected resumes only.
 * @returns One item per resume with its PDF readiness and printed differences.
 * @example <ResumeImpactList resumes={impact} />
 */
export function ResumeImpactList({ resumes }: { resumes: ResumeImpact[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {resumes.map(({ resumeId, name, language, ready, items }) => (
        <li key={resumeId} className="flex flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {name || "Untitled resume"} · {language}
            <ReadinessBadge ready={ready} />
          </p>
          <ul className="list-disc ps-5">
            {items.map((item, index) => (
              <ImpactLine key={index} item={item} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function StateChange({
  title,
  change,
  empty,
}: {
  title: string;
  change: CareerStateChange | null;
  empty: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h4 id={id} className="font-medium">
        {title}
      </h4>
      {!change || (!change.details.length && !change.resumes.length) ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <>
          <ul className="list-disc ps-5">
            {change.details.map(({ label, before, after }, index) => (
              <li key={index}>
                {label}: {before} → {after}
              </li>
            ))}
          </ul>
          {!change.resumes.length && (
            <p className="text-muted-foreground">No resume output changes.</p>
          )}
          <ResumeImpactList resumes={change.resumes} />
        </>
      )}
    </section>
  );
}

/** Attribute a shared edit's effects and ask the user to confirm them.
 * @param props Editor name, the current impact, and its confirmation state.
 * @returns Draft, proposal, and Save differences for every affected resume, with one confirmation.
 * @example <CareerImpactReview editor="Profile" impact={impact} confirmed={false} busy={false} onConfirm={set} />
 */
export function CareerImpactReview({
  editor,
  impact,
  error,
  confirmed,
  busy,
  onConfirm,
}: {
  editor: string;
  impact?: CareerImpact;
  /** Validation message when the merged draft cannot be saved. */
  error?: string;
  confirmed: boolean;
  busy: boolean;
  onConfirm: (confirmed: boolean) => void;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex min-w-0 flex-col gap-4 rounded-xl border bg-muted/50 p-4 text-sm wrap-anywhere"
    >
      <div>
        <h3 id={`${id}-heading`} className="font-medium">
          Impact on your resumes
        </h3>
        <p className="text-muted-foreground">
          {editor} is shared. Review every resume it changes before staging.
        </p>
      </div>
      {error && <p role="alert">The merged draft cannot be saved. {error}</p>}
      {impact && (
        <>
          <StateChange
            title="Already in your draft"
            change={impact.draft}
            empty={`No unsaved edits in ${editor}.`}
          />
          <StateChange
            title="Added by this proposal"
            change={impact.proposal}
            empty="No changes."
          />
          <StateChange
            title="What Save will change"
            change={impact.save}
            empty="No changes."
          />
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-confirm`}
              disabled={busy}
              checked={confirmed}
              onCheckedChange={(checked) => onConfirm(checked === true)}
            />
            <FieldLabel htmlFor={`${id}-confirm`}>
              I reviewed what Save will change
            </FieldLabel>
          </Field>
        </>
      )}
    </section>
  );
}

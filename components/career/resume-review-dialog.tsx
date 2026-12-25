"use client";

import { cn } from "cn";
import { Copy, Download, LoaderCircle } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DisclosureChevron,
  DisclosureGuide,
  DisclosureLabel,
  disclosureTriggerClassName,
} from "@/components/ui/disclosure";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import type { useResumeReview } from "@/hooks/output/use-resume-review";
import type { RichText } from "@/lib/career/wording";
import type { ResumeOutputTarget } from "@/types-and-constants/career";
import type {
  ReviewAdditionalEntry,
  ReviewEntry,
  ReviewField,
  ReviewLink,
} from "@/types-and-constants/resume-review";

type Review = ReturnType<typeof useResumeReview>;
type ActiveView = Extract<Review["view"], { kind: "review" }>;

function languageName(tag: string) {
  try {
    return (
      new Intl.DisplayNames("en", {
        type: "language",
        languageDisplay: "standard",
      }).of(tag) ?? tag
    );
  } catch {
    return tag;
  }
}

function SharedDisclosure({
  label,
  children,
  action,
}: {
  label: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Collapsible>
      <div className="flex items-start justify-between gap-2">
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              className={cn(disclosureTriggerClassName, "min-h-8")}
            />
          }
        >
          <DisclosureChevron />
          <DisclosureLabel>{label}</DisclosureLabel>
        </CollapsibleTrigger>
        {action}
      </div>
      <CollapsibleContent>
        <DisclosureGuide className="flex flex-col gap-2">
          {children}
        </DisclosureGuide>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Wording({ value }: { value: RichText }) {
  if (typeof value === "string") return value || "Blank";
  return value.map(({ text, emphasis, bold, href }, index) => (
    <span
      key={index}
      className={cn(bold && "font-semibold", emphasis && "italic")}
    >
      {text}
      {href && <span className="font-normal not-italic"> ({href})</span>}
    </span>
  ));
}

function SharedFields({
  fields,
  links,
}: {
  fields: ReviewField[];
  links: ReviewLink[];
}) {
  return (
    <dl className="grid gap-1 text-sm wrap-anywhere whitespace-pre-wrap">
      {[...fields, ...links].map((value) => {
        const shared = "fact" in value ? value.fact : value.shared;
        const effective =
          "effective" in value ? (value.effective ?? shared) : shared;
        return (
          <div key={value.id}>
            <dt className="inline font-medium">{value.label}</dt>
            <dd className="inline">
              {" · "}
              <Wording value={effective} />
              {"url" in value && typeof value.url === "string" && value.url && (
                <> · {value.url}</>
              )}
              {"override" in value && (
                <span className="block text-muted-foreground">
                  Career wording · <Wording value={shared} />
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function SharedEntry({ entry }: { entry: ReviewEntry }) {
  return (
    <div className="flex flex-col gap-2">
      <SharedFields
        fields={[...entry.fields, ...entry.achievements]}
        links={entry.links}
      />
      {entry.evidence?.map((evidence) => (
        <div key={evidence.attachmentId} className="flex flex-col gap-1">
          <p className="text-sm font-medium">{evidence.label}</p>
          <SharedFields fields={evidence.fields} links={evidence.links} />
        </div>
      ))}
    </div>
  );
}

function SharingPreview({
  review,
  view,
}: {
  review: Review;
  view: ActiveView;
}) {
  const { json } = view;
  return (
    <SharedDisclosure label="What you’re sharing">
      <p className="text-sm text-muted-foreground">
        JSON includes the saved content below, its wording sources, and the
        reviewed Layout settings.
      </p>
      {json.profile && (
        <SharedDisclosure label="Profile and contact information">
          <SharedFields
            fields={json.profile.fields}
            links={json.profile.links}
          />
        </SharedDisclosure>
      )}
      {json.summary && (
        <SharedDisclosure label="Summary">
          <SharedFields
            fields={[json.summary.heading, json.summary.wording]}
            links={[]}
          />
        </SharedDisclosure>
      )}
      {json.content.map((section) => (
        <SharedDisclosure key={section.sectionId} label={section.label}>
          <SharedFields fields={[section.heading]} links={[]} />
          {section.entries.map((entry) => (
            <SharedDisclosure key={entry.entryId} label={entry.label}>
              <SharedEntry entry={entry} />
            </SharedDisclosure>
          ))}
        </SharedDisclosure>
      ))}
      {json.additionalCareerDetails.map((entry) => (
        <SharedDisclosure
          key={entry.entryId}
          label={`${entry.sectionLabel} · ${entry.label}`}
          action={
            <Button
              size="xs"
              variant="outline"
              aria-label={`Deselect ${entry.label}`}
              onClick={() => review.select([entry.entryId], false)}
            >
              Deselect
            </Button>
          }
        >
          <SharedEntry entry={entry} />
        </SharedDisclosure>
      ))}
    </SharedDisclosure>
  );
}

function AdditionalDetails({
  review,
  view,
}: {
  review: Review;
  view: ActiveView;
}) {
  const groups = new Map<string, ReviewAdditionalEntry[]>();
  for (const entry of view.choices) {
    const group = groups.get(entry.sectionId);
    if (group) group.push(entry);
    else groups.set(entry.sectionId, [entry]);
  }
  return (
    <SharedDisclosure
      label={`Additional Career details · ${view.selected.size} selected`}
    >
      {groups.size === 0 && (
        <p className="text-sm text-muted-foreground">
          There are no unused entries available to add.
        </p>
      )}
      {Array.from(groups, ([sectionId, entries]) => {
        const label = entries[0].sectionLabel;
        const count = entries.filter(({ entryId }) =>
          view.selected.has(entryId),
        ).length;
        return (
          <SharedDisclosure
            key={sectionId}
            label={`${label} · ${count} selected`}
            action={
              <Button
                variant="outline"
                size="xs"
                aria-label={`${count === entries.length ? "Deselect" : "Select"} all in ${label}`}
                onClick={() =>
                  review.select(
                    entries.map(({ entryId }) => entryId),
                    count !== entries.length,
                  )
                }
              >
                {count === entries.length ? "Deselect all" : "Select all"}
              </Button>
            }
          >
            <FieldGroup className="gap-2">
              {entries.map((entry) => (
                <Field orientation="horizontal" key={entry.entryId}>
                  <Checkbox
                    id={`review-entry-${entry.entryId}`}
                    checked={view.selected.has(entry.entryId)}
                    onCheckedChange={(checked) =>
                      review.select([entry.entryId], checked)
                    }
                  />
                  <FieldLabel htmlFor={`review-entry-${entry.entryId}`}>
                    {entry.label}
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </SharedDisclosure>
        );
      })}
    </SharedDisclosure>
  );
}

function ReviewFiles({
  review,
  view,
  onIssue,
}: {
  review: Review;
  view: ActiveView;
  onIssue: (target: ResumeOutputTarget) => void;
}) {
  const [clipboard, setClipboard] = useState<{
    text: string;
    copied: boolean;
  } | null>(null);
  const feedback = clipboard?.text === view.instructions ? clipboard : null;
  const copy = async () => {
    const text = review.instructions();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setClipboard({ text, copied: true });
    } catch {
      setClipboard({ text, copied: false });
    }
  };
  const preparing = view.pdf === "preparing" || view.waiting;
  const ready = view.pdf === "ready";
  const issue = view.issues.find(({ target }) => target)?.target;
  return (
    <>
      {view.pdf === "blocked" && !view.waiting && (
        <Alert variant="attention">
          <AlertTitle>The saved PDF needs attention</AlertTitle>
          <AlertDescription>
            {view.issues[0]?.message ??
              "Fix the PDF readiness issues to prepare the saved PDF."}
          </AlertDescription>
          {issue && (
            <Button
              className="justify-self-start"
              size="xs"
              variant="outline"
              onClick={() => onIssue(issue)}
            >
              Go to issue
            </Button>
          )}
        </Alert>
      )}
      {view.pdf === "failed" && !view.waiting && (
        <Alert variant="attention">
          <AlertTitle>The saved PDF could not be prepared</AlertTitle>
          <AlertDescription>
            Retry the reviewed revision or continue with the JSON only.
          </AlertDescription>
          <Button
            className="justify-self-start"
            size="xs"
            variant="outline"
            onClick={review.retry}
          >
            Retry PDF
          </Button>
        </Alert>
      )}
      {preparing ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <LoaderCircle
            aria-hidden="true"
            className="size-4 motion-safe:animate-spin"
          />
          {view.waiting
            ? "Waiting for Save to finish…"
            : "Preparing saved PDF…"}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {ready && (
              <Button onClick={() => review.download("pdf")}>
                <Download data-icon="inline-start" />
                Download PDF
              </Button>
            )}
            <Button
              variant={ready ? "outline" : "default"}
              onClick={() => review.download("json")}
            >
              <Download data-icon="inline-start" />
              {ready ? "Download JSON" : "Download JSON only"}
            </Button>
            <Button variant="outline" onClick={() => void copy()}>
              <Copy data-icon="inline-start" />
              Copy review instructions
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {ready
              ? "Attach both files to your AI, paste the instructions, and add the job description."
              : "Attach the JSON to your AI, paste the instructions, and add the job description."}
          </p>
          <div
            role="status"
            className={feedback ? "text-sm text-muted-foreground" : "sr-only"}
          >
            {feedback &&
              (feedback.copied
                ? "Review instructions copied."
                : "Clipboard unavailable. Select and copy the instructions below.")}
          </div>
          {feedback && !feedback.copied && (
            <InputGroup>
              <InputGroupTextarea
                aria-label="Review instructions"
                rows={6}
                readOnly
                value={feedback.text}
                onFocus={({ currentTarget }) => currentTarget.select()}
              />
            </InputGroup>
          )}
        </>
      )}
    </>
  );
}

const unavailable = {
  "records-deleted":
    "Career details included in this review were deleted. Reopen the review to prepare files from your current saved content.",
  "resume-deleted": "The reviewed resume was deleted.",
  "workspace-changed":
    "The saved workspace changed. Reopen the review to prepare files from your current saved content.",
};

/** Open the review over the current editor while leaving its draft in place. */
export function ResumeReviewDialog({
  review,
  onIssue,
}: {
  review: Review;
  onIssue: (target: ResumeOutputTarget) => void;
}) {
  const { view } = review;
  return (
    <Dialog
      open={view.kind !== "closed"}
      onOpenChange={(open) => {
        if (!open) review.close();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review with your AI</DialogTitle>
          <DialogDescription>
            {view.kind === "review" ? (
              <>
                {view.json.resume.name} ·{" "}
                {languageName(view.json.resume.language)}
                <br />
                Saved revision {view.revision}
              </>
            ) : view.kind === "waiting" ? (
              "Waiting for Save to finish…"
            ) : (
              "Saved resume review"
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
          {view.kind === "invalid" && (
            <Alert variant="attention">
              <AlertTitle>This review is no longer available</AlertTitle>
              <AlertDescription>{unavailable[view.reason]}</AlertDescription>
            </Alert>
          )}
          {view.kind === "review" && (
            <>
              <p className="text-sm text-muted-foreground">
                Your unsaved changes are not included.
              </p>
              {view.offline && (
                <Alert variant="attention">
                  <AlertTitle>Working offline</AlertTitle>
                  <AlertDescription>
                    Changes or deletions made on another device may not have
                    synced yet. These files use the saved content available on
                    this device.
                  </AlertDescription>
                </Alert>
              )}
              {view.latestRevision > view.revision && (
                <Alert>
                  <AlertTitle>Newer saved content available</AlertTitle>
                  <AlertDescription>
                    You’re reviewing revision {view.revision}. Revision{" "}
                    {view.latestRevision} is available.
                  </AlertDescription>
                  <Button
                    className="justify-self-start"
                    variant="outline"
                    size="xs"
                    disabled={view.waiting}
                    onClick={review.refresh}
                  >
                    Refresh
                  </Button>
                </Alert>
              )}
              <AdditionalDetails review={review} view={view} />
              <Field orientation="horizontal">
                <Checkbox
                  id="review-include-profile"
                  checked={view.json.review.profileIncluded}
                  onCheckedChange={review.includeProfile}
                />
                <FieldLabel htmlFor="review-include-profile">
                  Include profile and contact information in JSON
                </FieldLabel>
              </Field>
              <p className="text-sm text-muted-foreground">
                The PDF includes the contact information printed on this saved
                resume. Free text and project links may also contain identifying
                information.
              </p>
              <SharingPreview review={review} view={view} />
              <ReviewFiles
                key={view.json.review.id}
                review={review}
                view={view}
                onIssue={onIssue}
              />
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={review.close}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

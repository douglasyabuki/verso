"use client";

import { cn } from "cn";
import { Copy, Download, Link2, LoaderCircle, LogIn } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import type { useResumeReview } from "@/hooks/output/use-resume-review";
import type { Releases } from "@/hooks/releases/use-releases";
import type { RichText } from "@/lib/career/wording";
import type { ResumeOutputTarget } from "@/types-and-constants/career";
import {
  REVIEW_LINK_LIMITS,
  type ReviewLinkSummary,
} from "@/types-and-constants/releases";
import type {
  ReviewAdditionalEntry,
  ReviewEntry,
  ReviewField,
  ReviewLink,
} from "@/types-and-constants/resume-review";

type Review = ReturnType<typeof useResumeReview>;
type ActiveView = Extract<Review["view"], { kind: "review" }>;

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
  readOnly = false,
}: {
  review: Review;
  view: ActiveView;
  readOnly?: boolean;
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
            !readOnly && (
              <Button
                size="xs"
                variant="outline"
                aria-label={`Deselect ${entry.label}`}
                onClick={() => review.select([entry.entryId], false)}
              >
                Deselect
              </Button>
            )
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

const linkTime = (value: string) => new Date(value).toLocaleString();

/** Confirm exactly what a new review link makes available before anything is sent. */
function ReviewLinkConfirmation({
  review,
  view,
  onCreate,
}: {
  review: Review;
  view: ActiveView;
  onCreate: () => void;
}) {
  const { json, step } = view;
  const creating = step.kind === "creating";
  const pdf = json.review.pdfAvailable;
  const additional = json.additionalCareerDetails;
  return (
    <AlertDialog
      open={creating || step.kind === "confirm"}
      onOpenChange={(open) => {
        if (!open) review.cancelLink();
      }}
    >
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] data-[size=default]:sm:max-w-xl data-[size=default]:lg:max-w-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Create a review link?</AlertDialogTitle>
          <AlertDialogDescription>
            Anyone with the link can open these files without signing in for{" "}
            {REVIEW_LINK_LIMITS.hours} hours, or until you revoke it. Copies
            already opened or downloaded cannot be recalled.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto text-sm">
          {step.notice && (
            <Alert variant="attention">
              <AlertTitle>{step.notice.title}</AlertTitle>
              <AlertDescription>{step.notice.message}</AlertDescription>
            </Alert>
          )}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Resume</dt>
            <dd className="wrap-anywhere">
              {json.resume.name || "Untitled resume"} · saved revision{" "}
              {view.revision}
            </dd>
            <dt className="text-muted-foreground">Files</dt>
            <dd>{pdf ? "Saved PDF and review JSON" : "Review JSON only"}</dd>
            {pdf && (
              <>
                <dt className="text-muted-foreground">Printed in PDF</dt>
                <dd className="wrap-anywhere">
                  {view.contacts.join(" · ") || "No contact information"}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Contact in JSON</dt>
            <dd>{json.review.profileIncluded ? "Included" : "Not included"}</dd>
            <dt className="text-muted-foreground">Unused details</dt>
            <dd className="wrap-anywhere">
              {additional.length
                ? additional
                    .map(
                      ({ sectionLabel, label }) => `${sectionLabel}: ${label}`,
                    )
                    .join(" · ")
                : "None"}
            </dd>
          </dl>
          <SharingPreview review={review} view={view} readOnly />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={creating}>Cancel</AlertDialogCancel>
          <Button disabled={creating} aria-busy={creating} onClick={onCreate}>
            {creating ? (
              <LoaderCircle
                aria-hidden="true"
                data-icon="inline-start"
                className="motion-safe:animate-spin"
              />
            ) : (
              <Link2 aria-hidden="true" data-icon="inline-start" />
            )}
            {creating
              ? "Creating link…"
              : step.unconfirmed
                ? "Retry"
                : "Create link and copy prompt"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** List this resume's active links, including those of earlier reviews. */
function ActiveReviewLinks({
  releases,
  resumeId,
}: {
  releases: Releases;
  resumeId: string;
}) {
  const [revoking, setRevoking] = useState<ReviewLinkSummary | null>(null);
  const { store, state } = releases;
  const links =
    state.list?.reviewLinks.filter((link) => link.resumeId === resumeId) ?? [];
  if (!links.length) return null;
  return (
    <section aria-label="Active review links" className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">Active review links</h4>
      <ul className="flex flex-col divide-y rounded-xl border px-3">
        {links.map((link) => (
          <li
            key={link.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
          >
            <span>
              Revision {link.revision} ·{" "}
              {link.pdfBytes === null ? "JSON only" : "PDF and JSON"} · expires{" "}
              <time dateTime={link.expiresAt}>{linkTime(link.expiresAt)}</time>
            </span>
            <Button
              size="xs"
              variant="destructive"
              disabled={state.busy !== null}
              onClick={() => setRevoking(link)}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <AlertDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this review link?</AlertDialogTitle>
            <AlertDialogDescription>
              Its page and files stop working for good. Copies already opened or
              downloaded cannot be recalled.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const link = revoking;
                setRevoking(null);
                if (link) void store.revokeReviewLink(link.id).catch(() => {});
              }}
            >
              Revoke link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

type Copied = {
  text: string;
  copied: boolean;
  /** Instructions these files had when the text was copied. */
  source: string;
  /** Set when the text is a prompt with this review link. */
  link?: ReviewLinkSummary;
};

/** Confirm a copy, or offer the text when the clipboard is unavailable. */
function CopyFeedback({
  feedback: { text, copied, link },
}: {
  feedback: Copied;
}) {
  const expiry = link && ` Its link works until ${linkTime(link.expiresAt)}.`;
  return (
    <>
      <p role="status" className="text-muted-foreground">
        {copied
          ? link
            ? `Prompt copied.${expiry}`
            : "Review instructions copied."
          : link
            ? `Clipboard unavailable. Select and copy the prompt below.${expiry}`
            : "Clipboard unavailable. Select and copy the instructions below."}
      </p>
      {!copied && (
        <InputGroup>
          <InputGroupTextarea
            aria-label={
              link ? "Prompt with review link" : "Review instructions"
            }
            rows={6}
            readOnly
            value={text}
            onFocus={({ currentTarget }) => currentTarget.select()}
          />
        </InputGroup>
      )}
    </>
  );
}

function ReviewFiles({
  review,
  releases,
  view,
  onIssue,
  onSignIn,
}: {
  review: Review;
  releases: Releases | null;
  view: ActiveView;
  onIssue: (target: ResumeOutputTarget) => void;
  onSignIn?: () => void;
}) {
  const [clipboard, setClipboard] = useState<Copied | null>(null);
  const feedback = clipboard?.source === view.instructions ? clipboard : null;
  const write = async (text: string, link?: ReviewLinkSummary) => {
    const source = view.instructions;
    try {
      await navigator.clipboard.writeText(text);
      setClipboard({ text, copied: true, source, link });
    } catch {
      setClipboard({ text, copied: false, source, link });
    }
  };
  const copy = async () => {
    const text = review.instructions();
    if (text) await write(text);
  };
  const copyPrompt = async (create: boolean) => {
    setClipboard(null);
    const result = await (create ? review.createLink() : review.copyLink());
    if (result) await write(result.prompt, result.link);
  };
  const { step } = view;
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
        <section
          aria-labelledby="review-files-heading"
          className="flex flex-col gap-3 rounded-xl border p-4"
        >
          <h3 id="review-files-heading" className="font-medium">
            Share files yourself
          </h3>
          <p className="text-muted-foreground">
            {ready
              ? "Attach both files to your AI and paste the instructions. Adding your target role or the job posting is optional but recommended."
              : "Attach the JSON to your AI and paste the instructions. Adding your target role or the job posting is optional but recommended."}
          </p>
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
          {feedback && !feedback.link && <CopyFeedback feedback={feedback} />}
        </section>
      )}
      {!releases && onSignIn && (
        <section
          aria-labelledby="review-link-heading"
          className="flex flex-col items-start gap-3 rounded-xl border p-4"
        >
          <h3 id="review-link-heading" className="font-medium">
            Use a review link
          </h3>
          <p className="text-muted-foreground">
            Sign in to copy one prompt with a link to the files instead of
            attaching them. Signing in opens your account’s own workspace and
            does not move the resumes saved in this browser.
          </p>
          <Button variant="outline" onClick={onSignIn}>
            <LogIn data-icon="inline-start" aria-hidden="true" />
            Sign in
          </Button>
        </section>
      )}
      {releases && (
        <section
          aria-labelledby="review-link-heading"
          className="flex flex-col gap-3 rounded-xl border p-4"
        >
          <h3 id="review-link-heading" className="font-medium">
            Use a review link
          </h3>
          {!preparing && (
            <>
              <p className="text-muted-foreground">
                Copy one prompt with a link to{" "}
                {ready ? "both files" : "the JSON"}. Adding your target role or
                the job posting is optional but recommended. Your AI must be
                able to open web addresses. The link expires after{" "}
                {REVIEW_LINK_LIMITS.hours} hours.
              </p>
              <Button
                className="self-start"
                variant="outline"
                disabled={!view.linkable || step.kind !== "idle"}
                aria-busy={step.kind === "checking"}
                onClick={() => void copyPrompt(false)}
              >
                <Link2 data-icon="inline-start" />
                {step.kind === "checking"
                  ? "Checking link…"
                  : "Copy prompt with review link"}
              </Button>
              <ReviewLinkConfirmation
                review={review}
                view={view}
                onCreate={() => void copyPrompt(true)}
              />
              {step.kind === "idle" && step.notice && (
                <Alert variant="attention">
                  <AlertTitle>{step.notice.title}</AlertTitle>
                  <AlertDescription>{step.notice.message}</AlertDescription>
                  <Button
                    className="justify-self-start"
                    size="xs"
                    variant="outline"
                    disabled={!view.linkable}
                    onClick={() => void copyPrompt(false)}
                  >
                    Retry
                  </Button>
                </Alert>
              )}
              {feedback?.link && <CopyFeedback feedback={feedback} />}
            </>
          )}
          <ActiveReviewLinks
            releases={releases}
            resumeId={view.json.resume.id}
          />
        </section>
      )}
      {!preparing && (
        <p className="text-muted-foreground">
          You can close this dialog and come back with the proposal. Verso
          remembers a review after you download its JSON or create its link,
          until you close or reload this tab. Keep the JSON if you’ll import the
          proposal later or on another device.
        </p>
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

/** Explain why the review ended, or show freshness notices above its content. */
function ReviewState({
  review,
  onRestart,
  children,
}: {
  review: Review;
  onRestart: () => void;
  children: (view: ActiveView) => ReactNode;
}) {
  const { view } = review;
  if (view.kind === "closed") return null;
  if (view.kind === "waiting")
    return <p role="status">Waiting for Save to finish…</p>;
  if (view.kind === "invalid")
    return (
      <Alert variant="attention">
        <AlertTitle>This review is no longer available</AlertTitle>
        <AlertDescription>{unavailable[view.reason]}</AlertDescription>
        <Button
          className="justify-self-start"
          variant="outline"
          size="xs"
          onClick={onRestart}
        >
          {view.reason === "resume-deleted"
            ? "Choose another resume"
            : "Start again"}
        </Button>
      </Alert>
    );
  return (
    <>
      {view.offline && (
        <Alert variant="attention">
          <AlertTitle>Working offline</AlertTitle>
          <AlertDescription>
            Changes or deletions made on another device may not have synced yet.
            These files use the saved content available on this device.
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
      {children(view)}
    </>
  );
}

/** Explain the whole review, then choose what the files include. */
export function ReviewSharePanel({
  review,
  linkOption,
  onRestart,
}: {
  review: Review;
  /** Whether this deployment offers review links at all. */
  linkOption: boolean;
  onRestart: () => void;
}) {
  return (
    <>
      <section
        aria-labelledby="review-overview-heading"
        className="flex flex-col gap-2 rounded-xl bg-muted/50 p-4"
      >
        <h3 id="review-overview-heading" className="font-medium">
          How it works
        </h3>
        <ol className="flex list-decimal flex-col gap-1 ps-5">
          <li>
            Choose what to share. Verso prepares a PDF and a JSON file from your
            saved resume.
          </li>
          <li>
            Give them to your AI with the prompt. Adding your target role or the
            job posting is optional but recommended. Your AI returns its
            suggestions as a JSON proposal.
          </li>
          <li>
            Add the proposal here and choose which suggestions to stage. Nothing
            changes in your resume until you save in each editor.
          </li>
        </ol>
        <p className="text-muted-foreground">
          Anyone can download the files, copy the prompt, and import a proposal.
          {linkOption && " Creating a review link requires signing in."}
        </p>
      </section>
      <ReviewState review={review} onRestart={onRestart}>
        {(view) => (
          <>
            <p className="text-muted-foreground">
              Saved revision {view.revision}. Your unsaved changes are not
              included.
            </p>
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
            <p className="text-muted-foreground">
              The PDF includes the contact information printed on this saved
              resume. Free text and project links may also contain identifying
              information.
            </p>
            <SharingPreview review={review} view={view} />
          </>
        )}
      </ReviewState>
    </>
  );
}

/** Hand the prepared files over directly or through a confirmed link. */
export function ReviewSendPanel({
  review,
  releases = null,
  onIssue,
  onSignIn,
  onRestart,
}: {
  review: Review;
  /** Owner's links; null for guests, who use the downloaded files. */
  releases?: Releases | null;
  onIssue: (target: ResumeOutputTarget) => void;
  /** Open sign-in for guests; omitted when accounts are unavailable. */
  onSignIn?: () => void;
  onRestart: () => void;
}) {
  return (
    <ReviewState review={review} onRestart={onRestart}>
      {(view) => (
        <ReviewFiles
          key={view.json.review.id}
          review={review}
          releases={releases}
          view={view}
          onIssue={onIssue}
          onSignIn={onSignIn}
        />
      )}
    </ReviewState>
  );
}

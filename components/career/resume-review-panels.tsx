"use client";

import { cn } from "cn";
import { Copy, Download, Link2, LoaderCircle, LogIn, Send } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import {
  AgentReviewList,
  ConnectorSteps,
  ReconnectHint,
} from "@/components/career/agent-reviews";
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import type { useResumeReview } from "@/hooks/output/use-resume-review";
import type { Releases } from "@/hooks/releases/use-releases";
import { reviewsText } from "@/lib/career/resume-review";
import type { RichText } from "@/lib/career/wording";
import {
  AGENT_REVIEW_LIMITS,
  type AgentReviewSummary,
  allows,
} from "@/types-and-constants/agent-review";
import type { ResumeOutputTarget } from "@/types-and-constants/career";
import {
  REVIEW_LINK_LIMITS,
  type ReviewLinkSummary,
} from "@/types-and-constants/releases";
import {
  REVIEW_AREAS,
  type ReviewAdditionalEntry,
  type ReviewArea,
  type ReviewEntry,
  type ReviewField,
  type ReviewLink,
  type ReviewPageGoal,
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
  const evidence = entry.evidence ?? [];
  if (
    [entry, ...evidence].every(
      ({ fields, links }) => !fields.length && !links.length,
    ) &&
    !entry.achievements.length
  )
    return (
      <p className="text-sm text-muted-foreground">
        Names only
        {evidence.length > 0 &&
          ` · ${evidence.map(({ label }) => label).join(" · ")}`}
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <SharedFields
        fields={[...entry.fields, ...entry.achievements]}
        links={entry.links}
      />
      {evidence.map((evidence) => (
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
        {reviewsText(json.review.areas)
          ? `JSON includes the saved content below${json.layout ? ", its wording sources, and the reviewed Layout settings" : " and its wording sources"}.`
          : "JSON includes the section and entry names below and the reviewed Layout settings. It leaves out the rest of the text."}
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

/** Show exactly what one upload shares, and wait for the customer's decision. */
function ShareConfirmation({
  review,
  view,
  open,
  busy,
  title,
  description,
  notice,
  recipient,
  visual,
  action,
  onConfirm,
  onCancel,
}: {
  review: Review;
  view: ActiveView;
  open: boolean;
  busy: boolean;
  title: string;
  description: ReactNode;
  notice?: { title: string; message: string };
  /** App that receives the review, when it is not open to anyone with a link. */
  recipient?: string;
  /** What shows the saved pages, in the file list and the contact label. */
  visual: { files: string; contacts: string };
  action: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { json, goal } = view;
  const pdf = json.review.pdfAvailable;
  const additional = json.additionalCareerDetails;
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] data-[size=default]:sm:max-w-xl data-[size=default]:lg:max-w-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto text-sm">
          {notice && (
            <Alert variant="attention">
              <AlertTitle>{notice.title}</AlertTitle>
              <AlertDescription>{notice.message}</AlertDescription>
            </Alert>
          )}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            {recipient && (
              <>
                <dt className="text-muted-foreground">Goes to</dt>
                <dd className="wrap-anywhere">{recipient}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Resume</dt>
            <dd className="wrap-anywhere">
              {json.resume.name || "Untitled resume"} · saved revision{" "}
              {view.revision}
            </dd>
            <dt className="text-muted-foreground">Review areas</dt>
            <dd>{json.review.areas.join(", ")}</dd>
            {recipient && json.review.areas.includes("Layout") && (
              <>
                <dt className="text-muted-foreground">Page count goal</dt>
                <dd>
                  {goal.kind === "max"
                    ? `At most ${goal.pages} ${goal.pages === 1 ? "page" : "pages"}`
                    : goal.kind === "keep"
                      ? "Keep current page count"
                      : "No page limit"}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Files</dt>
            <dd>{pdf ? visual.files : "Review JSON only"}</dd>
            {pdf && (
              <>
                <dt className="text-muted-foreground">{visual.contacts}</dt>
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
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button disabled={busy} aria-busy={busy} onClick={onConfirm}>
            {busy && (
              <LoaderCircle
                aria-hidden="true"
                data-icon="inline-start"
                className="motion-safe:animate-spin"
              />
            )}
            {action}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Confirm the files one review link would open to anyone who has it. */
function ReviewLinkConfirmation({
  review,
  view,
  onCreate,
}: {
  review: Review;
  view: ActiveView;
  onCreate: () => void;
}) {
  const { step } = view;
  const creating = step.kind === "creating";
  return (
    <ShareConfirmation
      review={review}
      view={view}
      open={creating || step.kind === "confirm"}
      busy={creating}
      title="Create a review link?"
      description={`Anyone with the link can open these files without signing in for ${REVIEW_LINK_LIMITS.hours} hours, or until you revoke it. Copies already opened or downloaded cannot be recalled.`}
      notice={step.notice}
      visual={{
        files: "Saved PDF and review JSON",
        contacts: "Printed in PDF",
      }}
      action={
        creating ? (
          "Creating link…"
        ) : (
          <>
            <Link2 aria-hidden="true" data-icon="inline-start" />
            {step.unconfirmed ? "Retry" : "Create link and copy prompt"}
          </>
        )
      }
      onConfirm={onCreate}
      onCancel={review.cancelLink}
    />
  );
}

/** Send the review to one connected AI app and follow its answer. */
function SendToAgent({
  review,
  view,
  agents,
  usable,
  onSuggestions,
}: {
  review: Review;
  view: ActiveView;
  agents: AgentReviews;
  /** Whether the files are ready and the choices complete. */
  usable: boolean;
  onSuggestions: (review: AgentReviewSummary) => void;
}) {
  const id = useId();
  const { connections, error } = agents.state;
  const [picked, setPicked] = useState("");
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(
    null,
  );
  if (!connections)
    return error ? (
      <section className="flex flex-col items-start gap-2 rounded-xl border p-4">
        <p role="alert">Connected AI apps could not be loaded. {error}</p>
        <Button
          size="xs"
          variant="outline"
          onClick={() =>
            void agents.store.load({ supersede: true }).catch(() => {})
          }
        >
          Retry
        </Button>
      </section>
    ) : null;
  const { connectorUrl, reviews } = connections;
  const apps = connections.apps.filter((item) => allows(item, "review"));
  const stored = reviews.filter(
    ({ resumeId }) => resumeId === view.json.resume.id,
  );
  const app = apps.find((item) => item.id === picked) ?? apps[0];
  const sent = view.sent && reviews.find((item) => item.id === view.sent!.id);
  const waiting = sent && !sent.proposal ? sent : null;
  const { send } = view;
  const target = apps.find((item) => item.id === send.appId);
  const recipient = target ? `${target.name} (${target.host})` : "";
  if (!connectorUrl && !stored.length) return null;
  const message =
    waiting &&
    `Use Verso to review my resume. Open review ${waiting.reviewId}, read every part, and send your suggestions back to Verso.`;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <h3 id={`${id}-heading`} className="font-medium">
        Send to a connected AI
      </h3>
      {connectorUrl && !app && (
        <>
          <p className="text-muted-foreground">
            Connect ChatGPT, Claude, or another AI app once. Then you can send
            reviews and get suggestions back without attaching or pasting files.
          </p>
          <ConnectorSteps url={connectorUrl} />
          <p className="text-muted-foreground">
            Come back here when you’re done. The app appears in this section.
          </p>
        </>
      )}
      {connectorUrl && app && usable && (
        <>
          <p className="text-muted-foreground">
            The app reads this review from Verso and sends its suggestions back.
            It can read the review for {AGENT_REVIEW_LIMITS.hours} hours.
          </p>
          {apps.length > 1 && (
            <RadioGroup
              aria-label="AI app"
              value={app.id}
              onValueChange={(value: string) => setPicked(value)}
            >
              {apps.map((item) => (
                <Field key={item.id} orientation="horizontal">
                  <RadioGroupItem id={`${id}-${item.id}`} value={item.id} />
                  <FieldLabel htmlFor={`${id}-${item.id}`}>
                    {item.name} ({item.host})
                  </FieldLabel>
                </Field>
              ))}
            </RadioGroup>
          )}
          {app.needsReconnect && <ReconnectHint name={app.name} />}
          <Button
            className="self-start"
            disabled={!view.sendable || send.kind !== "idle"}
            onClick={() => {
              setCopied(null);
              review.askToSend(app.id);
            }}
          >
            <Send data-icon="inline-start" aria-hidden="true" />
            {waiting ? `Send again to ${app.name}` : `Send to ${app.name}`}
          </Button>
        </>
      )}
      {target && (
        <ShareConfirmation
          review={review}
          view={view}
          open={send.kind !== "idle"}
          busy={send.kind === "sending"}
          title={`Send this review to ${target.name}?`}
          description={`Only ${target.name} can read it, for ${AGENT_REVIEW_LIMITS.hours} hours or until you remove it. Verso cannot recall what the app already read.`}
          notice={send.notice}
          recipient={recipient}
          visual={{
            files: view.json.layoutTests?.tests.length
              ? `Images of the saved pages, up to ${AGENT_REVIEW_LIMITS.previews} tested layouts, and review JSON`
              : "Images of the saved pages and review JSON",
            contacts: "Shown on the pages",
          }}
          action={
            send.kind === "sending"
              ? "Sending…"
              : send.unconfirmed
                ? "Retry"
                : `Send to ${target.name}`
          }
          onConfirm={() => void review.send()}
          onCancel={review.cancelSend}
        />
      )}
      {waiting && message && (
        <div className="flex flex-col items-start gap-2 rounded-xl bg-muted/50 p-3">
          <p role="status">
            <span className="font-medium">Sent to {waiting.appName}.</span> Now
            ask it to start. Suggestions appear here when they are ready.
          </p>
          <p className="text-muted-foreground">
            Paste this message in {waiting.appName}
            {reviewsText(view.json.review.areas)
              ? ", and add your target role or the job posting if you have one"
              : ""}
            :
          </p>
          <p className="w-full rounded-lg border bg-background p-2 wrap-anywhere select-all">
            {message}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(message);
                setCopied({ id: waiting.id, ok: true });
              } catch {
                setCopied({ id: waiting.id, ok: false });
              }
            }}
          >
            <Copy data-icon="inline-start" aria-hidden="true" />
            Copy message
          </Button>
          {copied?.id === waiting.id && (
            <p role="status" className="text-muted-foreground">
              {copied.ok
                ? "Message copied."
                : "Clipboard unavailable. Select and copy the message above."}
            </p>
          )}
        </div>
      )}
      <AgentReviewList
        agents={agents}
        reviews={stored}
        label="Sent reviews of this resume"
        onOpen={onSuggestions}
      />
    </section>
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

const setupIssues = {
  areas: "Choose at least one area.",
  pdf: "Layout needs the saved PDF. Prepare it or choose another area.",
  goal: "Enter a whole number of 1 or more pages.",
};

/** Explain a missing PDF, what it means for the chosen areas, and how to fix it. */
function ReviewPdfNotice({
  review,
  view,
  onIssue,
}: {
  review: Review;
  view: ActiveView;
  onIssue: (target: ResumeOutputTarget) => void;
}) {
  if (view.waiting || (view.pdf !== "blocked" && view.pdf !== "failed"))
    return null;
  const issue = view.issues.find(({ target }) => target)?.target;
  const blocked = view.pdf === "blocked";
  return (
    <Alert variant="attention">
      <AlertTitle>
        {blocked
          ? "The saved PDF needs attention"
          : "The saved PDF could not be prepared"}
      </AlertTitle>
      <AlertDescription>
        {blocked &&
          `${view.issues[0]?.message ?? "Fix the PDF readiness issues to prepare the saved PDF."} `}
        {view.setupIssue === "pdf"
          ? setupIssues.pdf
          : view.requested.has("Layout")
            ? "Layout can’t be reviewed without the PDF. The other areas continue with the JSON only."
            : "You can continue with the JSON only."}
      </AlertDescription>
      {blocked ? (
        issue && (
          <Button
            className="justify-self-start"
            size="xs"
            variant="outline"
            onClick={() => onIssue(issue)}
          >
            Go to issue
          </Button>
        )
      ) : (
        <Button
          className="justify-self-start"
          size="xs"
          variant="outline"
          onClick={review.retry}
        >
          Retry PDF
        </Button>
      )}
    </Alert>
  );
}

const areaDescriptions: Record<ReviewArea, string> = {
  Wording: "Clarity, grammar, and impact of the text.",
  "Content & order": "What to include or leave out, and in what order.",
  Layout: "Spacing, typography, arrangements, and page breaks.",
};

/** Choose the parts of the resume the AI may suggest changes to. */
function ReviewAreas({ review, view }: { review: Review; view: ActiveView }) {
  const id = useId();
  const { areas } = view.json.review;
  const invalid = view.setupIssue === "areas";
  return (
    <FieldSet className="gap-3">
      <FieldLegend variant="label">What should your AI review?</FieldLegend>
      <FieldGroup data-slot="checkbox-group" className="gap-3">
        {REVIEW_AREAS.map((area, index) => {
          const unavailable =
            area === "Layout" &&
            (view.pdf === "blocked" || view.pdf === "failed");
          return (
            <Field
              key={area}
              orientation="horizontal"
              data-disabled={unavailable || undefined}
              data-invalid={invalid || undefined}
            >
              <Checkbox
                id={`${id}-${index}`}
                disabled={unavailable}
                aria-invalid={invalid || undefined}
                aria-describedby={`${id}-${index}-description${invalid ? ` ${id}-error` : ""}`}
                checked={areas.includes(area)}
                onCheckedChange={(checked) => review.chooseArea(area, checked)}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${id}-${index}`}>{area}</FieldLabel>
                <FieldDescription id={`${id}-${index}-description`}>
                  {unavailable
                    ? "Needs the saved PDF."
                    : areaDescriptions[area]}
                </FieldDescription>
              </FieldContent>
            </Field>
          );
        })}
      </FieldGroup>
      {invalid && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {setupIssues.areas}
        </p>
      )}
    </FieldSet>
  );
}

/** Choose how many pages the AI should aim for. */
function PageGoal({ review, view }: { review: Review; view: ActiveView }) {
  const id = useId();
  const { goal, pages } = view;
  // Keeps what was typed while it is not a valid number.
  const [text, setText] = useState(
    goal.kind === "max" && goal.pages >= 1 ? String(goal.pages) : "",
  );
  const invalid = view.setupIssue === "goal";
  const setMaximum = (value: string) => {
    setText(value);
    review.chooseGoal({
      kind: "max",
      pages: /^\d+$/.test(value.trim()) ? Number(value) : Number.NaN,
    });
  };
  const options = [
    { kind: "none", label: "No page limit" },
    {
      kind: "keep",
      label: "Keep current page count",
      hint:
        pages !== null &&
        `Currently ${pages} ${pages === 1 ? "page" : "pages"}`,
    },
    { kind: "max", label: "Maximum number of pages" },
  ] as const;
  return (
    <FieldSet className="gap-3">
      <FieldLegend variant="label" id={`${id}-legend`}>
        Page count goal
      </FieldLegend>
      <FieldDescription id={`${id}-description`}>
        A goal for your AI, not a guarantee. It doesn’t change your Layout
        settings or page warning threshold.
      </FieldDescription>
      <RadioGroup
        aria-labelledby={`${id}-legend`}
        aria-describedby={`${id}-description`}
        value={goal.kind}
        onValueChange={(kind: ReviewPageGoal["kind"]) => {
          if (kind === "max") setMaximum(String(pages ?? 1));
          else review.chooseGoal({ kind });
        }}
      >
        {options.map((option) => (
          <Field key={option.kind} orientation="horizontal">
            <RadioGroupItem
              id={`${id}-${option.kind}`}
              value={option.kind}
              aria-describedby={
                "hint" in option && option.hint ? `${id}-hint` : undefined
              }
            />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-${option.kind}`}>
                {option.label}
              </FieldLabel>
              {"hint" in option && option.hint && (
                <FieldDescription id={`${id}-hint`}>
                  {option.hint}
                </FieldDescription>
              )}
            </FieldContent>
          </Field>
        ))}
      </RadioGroup>
      {goal.kind === "max" && (
        <Field className="ps-6" data-invalid={invalid || undefined}>
          <FieldLabel htmlFor={`${id}-pages`}>Maximum pages</FieldLabel>
          <Input
            id={`${id}-pages`}
            className="max-w-24"
            inputMode="numeric"
            autoComplete="off"
            value={text}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-pages-error` : undefined}
            onChange={(event) => setMaximum(event.target.value)}
          />
          {invalid && (
            <p
              id={`${id}-pages-error`}
              role="alert"
              className="text-sm text-destructive"
            >
              {setupIssues.goal}
            </p>
          )}
        </Field>
      )}
    </FieldSet>
  );
}

function ReviewFiles({
  review,
  releases,
  agents,
  onSuggestions,
  view,
  onIssue,
  onSignIn,
  onChangeSetup,
}: {
  review: Review;
  releases: Releases | null;
  agents: AgentReviews | null;
  onSuggestions: (review: AgentReviewSummary) => void;
  view: ActiveView;
  onIssue: (target: ResumeOutputTarget) => void;
  onSignIn?: () => void;
  onChangeSetup: () => void;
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
  const { step, json } = view;
  const preparing =
    view.pdf === "preparing" || view.waiting || view.testing !== null;
  const ready = view.pdf === "ready";
  const usable = !preparing && !view.setupIssue;
  const roleHint = reviewsText(json.review.areas)
    ? " Adding your target role or the job posting is optional but recommended."
    : "";
  return (
    <>
      <ReviewPdfNotice review={review} view={view} onIssue={onIssue} />
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-4 py-2">
        <p>
          <span className="font-medium">Review areas:</span>{" "}
          {json.review.areas.join(", ") || "None"}
        </p>
        <Button size="xs" variant="outline" onClick={onChangeSetup}>
          Change review areas
        </Button>
      </div>
      {!preparing && view.setupIssue && view.setupIssue !== "pdf" && (
        <p role="alert" className="text-sm text-destructive">
          {setupIssues[view.setupIssue]}
        </p>
      )}
      {agents && (
        <SendToAgent
          review={review}
          view={view}
          agents={agents}
          usable={usable}
          onSuggestions={onSuggestions}
        />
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
            : view.testing
              ? "Testing layout changes…"
              : "Preparing saved PDF…"}
          {!view.waiting && view.testing && view.testing.total > 0 && (
            // Announcing every step would interrupt screen reader users.
            <span aria-hidden="true" className="tabular-nums">
              {view.testing.done} of {view.testing.total}
            </span>
          )}
        </p>
      ) : (
        usable && (
          <section
            aria-labelledby="review-files-heading"
            className="flex flex-col gap-3 rounded-xl border p-4"
          >
            <h3 id="review-files-heading" className="font-medium">
              Share files yourself
            </h3>
            <p className="text-muted-foreground">
              {ready
                ? "Attach both files to your AI and paste the instructions."
                : "Attach the JSON to your AI and paste the instructions."}
              {roleHint}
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
        )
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
          {usable && (
            <>
              <p className="text-muted-foreground">
                Copy one prompt with a link to{" "}
                {ready ? "both files" : "the JSON"}.{roleHint} Your AI must be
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
      {usable && (
        <p className="text-muted-foreground">
          You can close this dialog and come back with the proposal. Verso
          remembers a review after you download its JSON, create its link, or
          send it, until you close or reload this tab. Keep the JSON if you’ll
          import the proposal later or on another device.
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

/** Explain the whole review, then choose its areas and what the files include. */
export function ReviewSharePanel({
  review,
  linkOption,
  onIssue,
  onRestart,
}: {
  review: Review;
  /** Whether this deployment offers review links at all. */
  linkOption: boolean;
  onIssue: (target: ResumeOutputTarget) => void;
  onRestart: () => void;
}) {
  const layoutOnly =
    review.view.kind === "review" &&
    review.view.requested.size === 1 &&
    review.view.requested.has("Layout");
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
            Choose what to review and share. Verso prepares a PDF and a JSON
            file from your saved resume.
          </li>
          <li>
            Give them to your AI with the prompt.
            {!layoutOnly &&
              " Adding your target role or the job posting is optional but recommended."}{" "}
            Your AI returns its suggestions as a JSON proposal.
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
            <ReviewPdfNotice review={review} view={view} onIssue={onIssue} />
            <ReviewAreas review={review} view={view} />
            {view.json.review.areas.includes("Layout") && (
              <PageGoal review={review} view={view} />
            )}
            <h3 className="font-medium">What to share</h3>
            <p className="text-muted-foreground">
              Saved revision {view.revision}. Your unsaved changes are not
              included.
            </p>
            {reviewsText(view.json.review.areas) && (
              <>
                <AdditionalDetails review={review} view={view} />
                <Field orientation="horizontal">
                  <Checkbox
                    id="review-include-profile"
                    checked={view.includeProfile}
                    onCheckedChange={review.includeProfile}
                  />
                  <FieldLabel htmlFor="review-include-profile">
                    Include profile and contact information in JSON
                  </FieldLabel>
                </Field>
              </>
            )}
            <p className="text-muted-foreground">
              The PDF includes the contact information printed on this saved
              resume. Free text and project links may also contain identifying
              information.
            </p>
            {view.json.review.areas.length > 0 && (
              <SharingPreview review={review} view={view} />
            )}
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
  agents = null,
  onSuggestions = () => {},
  onIssue,
  onSignIn,
  onChangeSetup,
  onRestart,
}: {
  review: Review;
  /** Owner's links; null for guests, who use the downloaded files. */
  releases?: Releases | null;
  /** Owner's connected AI apps; null for guests. */
  agents?: AgentReviews | null;
  /** Open suggestions an app sent back. */
  onSuggestions?: (review: AgentReviewSummary) => void;
  onIssue: (target: ResumeOutputTarget) => void;
  /** Open sign-in for guests; omitted when accounts are unavailable. */
  onSignIn?: () => void;
  /** Return to the review areas and sharing choices. */
  onChangeSetup: () => void;
  onRestart: () => void;
}) {
  return (
    <ReviewState review={review} onRestart={onRestart}>
      {(view) => (
        <ReviewFiles
          key={view.json.review.id}
          review={review}
          releases={releases}
          agents={agents}
          onSuggestions={onSuggestions}
          view={view}
          onIssue={onIssue}
          onSignIn={onSignIn}
          onChangeSetup={onChangeSetup}
        />
      )}
    </ReviewState>
  );
}

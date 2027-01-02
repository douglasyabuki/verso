"use client";

import { Copy, Download } from "lucide-react";
import { type ReactNode, useId, useMemo, useRef, useState } from "react";

import { type AiStep, AiStepDialog } from "@/components/career/ai-step-dialog";
import { CareerProposalReviewPanel } from "@/components/career/career-proposal-review";
import { CareerSharePanel } from "@/components/career/career-share-panel";
import { FileCard } from "@/components/shared/file-card";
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
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { Textarea } from "@/components/ui/textarea";
import type {
  CareerProposalReview,
  CareerProposals,
} from "@/hooks/review/use-career-proposal";
import type { ReceivedCareer } from "@/hooks/review/use-received-career";
import { careerInstructions } from "@/lib/career/career-guide";
import {
  type CareerDetailsExport,
  type CareerShareSelection,
  exportCareerDetails,
} from "@/lib/career/career-share";
import { CAREER_PROPOSAL_LIMITS } from "@/lib/career/career-update-proposal";
import { errorMessage } from "@/lib/error-message";
import type { CareerHead } from "@/stores/career/persistence";
import { JSON_FILES, mib } from "@/types-and-constants/career";

export const CAREER_AI_NAME = "Manage Career details with your AI";
/** Longest text offered for pasting; most AI apps cut off more. */
const PASTE_LIMIT = 100_000;

export type CareerAiStep = "share" | "give" | "add" | "review";

/** Where the user is in managing Career details with an AI. */
export type CareerAiFlow = {
  open: boolean;
  step: CareerAiStep;
  /** Lets Verso recognize repeated suggestions from one conversation. */
  handoffId: string;
  sharing: boolean;
  selection: CareerShareSelection;
  /** Saved revision for which `selection` was made. */
  revision: number;
  /** Proposal on screen; the newest one when absent. */
  proposalId?: string;
};

const steps: readonly AiStep<CareerAiStep>[] = [
  {
    id: "share",
    label: "Choose what to share",
    description:
      "Choose what your AI should do and what it receives. Nothing leaves Verso yet.",
  },
  {
    id: "give",
    label: "Give it to your AI",
    description:
      "Use any AI you like. It asks you questions and returns suggestions.",
  },
  {
    id: "add",
    label: "Add suggestions",
    description:
      "Add what your AI returned. Verso reads it in this browser and saves nothing to your Career details.",
  },
  {
    id: "review",
    label: "Review",
    description:
      "Select the suggestions you want. They become one unsaved update that you check and Save.",
  },
];

/** Hand over the instructions and details as text or files. */
function GivePanel({
  instructions,
  details,
  onDownload,
  children,
}: {
  instructions: string;
  /** JSON text of the shared details, or null when nothing is shared. */
  details: string | null;
  onDownload: (content: string, filename: string) => void;
  /** Connected AI apps. */
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState<{ text: string; ok: boolean } | null>(
    null,
  );
  const text = details
    ? `${instructions}\n## My Career details\n\n\`\`\`json\n${details}\n\`\`\`\n`
    : instructions;
  const pasteable = text.length <= PASTE_LIMIT;
  const feedback = copied?.text === text ? copied : null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ text, ok: true });
    } catch {
      setCopied({ text, ok: false });
    }
  };
  return (
    <>
      <section
        aria-label="Copy or download"
        className="flex flex-col items-start gap-3"
      >
        <h3 className="font-medium">Copy or download</h3>
        <p className="text-muted-foreground">
          {pasteable
            ? "Paste the text into your AI, or attach the files. You can also attach a resume or notes."
            : "This is too long to paste. Attach both files to your AI. You can also attach a resume or notes."}{" "}
          Verso’s servers don’t receive it. Your AI’s provider does.
        </p>
        <div className="flex flex-wrap gap-2">
          {pasteable && (
            <Button onClick={() => void copy()}>
              <Copy aria-hidden="true" data-icon="inline-start" />
              {details ? "Copy instructions and details" : "Copy instructions"}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() =>
              onDownload(instructions, "verso-career-instructions.md")
            }
          >
            <Download aria-hidden="true" data-icon="inline-start" />
            Download instructions
          </Button>
          {details && (
            <Button
              variant="outline"
              onClick={() => onDownload(details, "verso-career-details.json")}
            >
              <Download aria-hidden="true" data-icon="inline-start" />
              Download details
            </Button>
          )}
        </div>
        {feedback && (
          <p role="status" className="text-muted-foreground">
            {feedback.ok
              ? "Copied. Paste it into a new conversation with your AI."
              : "Clipboard unavailable. Download the files instead."}
          </p>
        )}
      </section>
      {children}
    </>
  );
}

/** Take suggestions as pasted text or a file, and list those already added. */
function AddPanel({
  proposals,
  text,
  onText,
  error,
  file,
  onFile,
  onDismissFile,
  onReview,
  onRemove,
}: {
  proposals: CareerProposals;
  text: string;
  onText: (text: string) => void;
  error: string;
  /** Chosen file that was not added. */
  file: File | null;
  onFile: (file: File) => void;
  onDismissFile: () => void;
  onReview: (id: string) => void;
  onRemove: (review: CareerProposalReview) => void;
}) {
  const id = useId();
  const pasteError = file ? "" : error;
  return (
    <FieldGroup className="gap-5">
      <Field data-invalid={Boolean(pasteError) || undefined}>
        <FieldLabel htmlFor={`${id}-text`}>Paste the suggestions</FieldLabel>
        <Textarea
          id={`${id}-text`}
          rows={6}
          spellCheck={false}
          className="max-h-64 font-mono text-xs"
          placeholder={'{ "format": "verso.career-proposal", … }'}
          aria-invalid={Boolean(pasteError) || undefined}
          aria-describedby={pasteError ? `${id}-error` : undefined}
          value={text}
          onChange={(event) => onText(event.target.value)}
        />
        {pasteError && <FieldError id={`${id}-error`}>{pasteError}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-file`}>Or choose the file</FieldLabel>
        <FileDropzone
          id={`${id}-file`}
          accept={JSON_FILES}
          maxBytes={CAREER_PROPOSAL_LIMITS.bytes}
          invalid={Boolean(file && error)}
          hint={`JSON · Up to ${mib(CAREER_PROPOSAL_LIMITS.bytes)}`}
          onSelect={([chosen]) => onFile(chosen)}
        />
        {file && (
          <FileCard
            file={file}
            inputId={`${id}-file`}
            state={error ? "error" : "processing"}
            status={error ? "Not added" : "Reading suggestions…"}
            error={error}
            onDismiss={error ? onDismissFile : undefined}
          />
        )}
      </Field>
      {proposals.reviews.length > 0 && (
        <section
          aria-label="Suggestions you added"
          className="flex flex-col gap-2"
        >
          <h3 className="font-medium">Suggestions you added</h3>
          <ul className="flex flex-col divide-y rounded-xl border px-3">
            {proposals.reviews.map((review) => (
              <li
                key={review.work.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="min-w-0 flex-1 basis-48 wrap-anywhere">
                  {proposalName(review)}
                  <span className="block text-xs text-muted-foreground">
                    {review.counts.remaining} left to review
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onReview(review.work.id)}
                >
                  Review
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${proposalName(review)}`}
                  onClick={() => onRemove(review)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </FieldGroup>
  );
}

/** Name a proposal by its origin and time. */
function proposalName({ work, rows }: CareerProposalReview): string {
  return `${rows.length} ${rows.length === 1 ? "suggestion" : "suggestions"} from ${work.received?.appName ?? "your AI"}, ${new Date(work.addedAt).toLocaleString()}`;
}

/** Guide a Career details handoff from sharing to one unsaved update.
 * @param props Flow owned by the workspace, saved workspace, stored proposals, and callbacks that leave the dialog.
 * @returns A Settings-sized dialog. Closing it keeps every suggestion and choice.
 * @example <CareerAiDialog flow={flow} onFlow={merge} head={head} language="en-US" proposals={proposals} onPrepare={prepare} onOpenUpdate={open} onOpen={navigate} onDownload={download} received={received} notice="" />
 */
export function CareerAiDialog({
  flow,
  onFlow,
  head,
  language,
  proposals,
  notice,
  onPrepare,
  onOpenUpdate,
  onOpen,
  onDownload,
  received,
  connected,
}: {
  flow: CareerAiFlow | null;
  onFlow: (change: Partial<CareerAiFlow>) => void;
  head: CareerHead;
  language: string;
  proposals: CareerProposals;
  /** Why the last attempt to prepare an update stopped. */
  notice: string;
  onPrepare: (id: string) => void;
  /** Open the unsaved update made from a proposal. */
  onOpenUpdate: (id: string) => void;
  /** Leave for a record. */
  onOpen: (destination: string) => void;
  onDownload: (content: string, filename: string) => void;
  /** Suggestions from connected AI apps. */
  received: ReceivedCareer;
  /** Sending to connected AI apps, for signed-in users. */
  connected?: (details: CareerDetailsExport | null) => ReactNode;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<CareerProposalReview | null>(null);
  const open = flow?.open ?? false;
  const step = flow?.step ?? "share";
  const { document, workspaceId, revision } = head;
  const review =
    proposals.reviews.find(({ work }) => work.id === flow?.proposalId) ??
    proposals.reviews[0];
  const busy = proposals.preparing;
  const details = useMemo(
    () =>
      open && flow?.sharing && (step === "share" || step === "give")
        ? exportCareerDetails(
            document,
            { handoffId: flow.handoffId, workspaceId, revision },
            flow.selection,
          )
        : null,
    [open, step, flow, document, workspaceId, revision],
  );
  const go = (next: CareerAiStep) => onFlow({ step: next });

  const add = async (source: string) => {
    setError("");
    try {
      const id = await proposals.progress.add(source);
      setText("");
      setFile(null);
      onFlow({ step: "review", proposalId: id });
    } catch (problem) {
      setError(errorMessage(problem));
    }
  };
  const readFile = async (chosen: File) => {
    setFile(chosen);
    setError("");
    let source: string;
    try {
      source = await chosen.text();
    } catch {
      setError("The file could not be read.");
      return;
    }
    await add(source);
  };

  let panel: ReactNode = null;
  let next: ReactNode;
  if (flow && step === "share") {
    panel = (
      <CareerSharePanel
        document={document}
        language={language}
        sharing={flow.sharing}
        selection={flow.selection}
        details={details}
        onSharing={(sharing) => onFlow({ sharing })}
        onChange={(change) =>
          onFlow({ selection: { ...flow.selection, ...change } })
        }
      />
    );
    next = <Button onClick={() => go("give")}>Continue</Button>;
  } else if (flow && step === "give") {
    panel = (
      <GivePanel
        instructions={careerInstructions({
          handoffId: flow.handoffId,
          handoff: { via: "files", details: flow.sharing },
          goals: flow.selection.goals,
          languages: document.languages,
        })}
        details={details && JSON.stringify(details)}
        onDownload={onDownload}
      >
        {connected?.(details)}
      </GivePanel>
    );
    next = <Button onClick={() => go("add")}>I have the suggestions</Button>;
  } else if (step === "add") {
    panel = (
      <AddPanel
        proposals={proposals}
        text={text}
        onText={(value) => {
          setText(value);
          setFile(null);
          setError("");
        }}
        error={error}
        file={file}
        onFile={(chosen) => void readFile(chosen)}
        onDismissFile={() => {
          setFile(null);
          setError("");
        }}
        onReview={(proposalId) => onFlow({ step: "review", proposalId })}
        onRemove={setRemoving}
      />
    );
    next = (
      <Button
        disabled={!text.trim() && !review}
        onClick={() => (text.trim() ? void add(text) : go("review"))}
      >
        Review suggestions
      </Button>
    );
  } else if (step === "review") {
    if (!review)
      panel = (
        <p className="text-muted-foreground">
          {proposals.loaded
            ? "No suggestions yet. Add what your AI returned first."
            : "Loading your suggestions…"}
        </p>
      );
    else {
      const { id } = review.work;
      const newer = received.newer(review);
      const foreign =
        review.proposal.workspaceId !== undefined &&
        review.proposal.workspaceId !== workspaceId;
      panel = (
        <CareerProposalReviewPanel
          key={id}
          review={review}
          proposals={proposals}
          document={document}
          busy={busy || review.staged}
          notice={notice}
          onOpen={onOpen}
        >
          {proposals.reviews.length > 1 && (
            <p className="text-muted-foreground">
              Showing {proposalName(review)}. Choose another one in Add
              suggestions.
            </p>
          )}
          {newer && (
            <Alert>
              <AlertTitle>{newer.appName} sent a newer version</AlertTitle>
              <AlertDescription>
                Your choices stay for suggestions that did not change.
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => void received.open(newer)}
                >
                  Review new version
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {foreign && (
            <Alert variant="attention">
              <AlertTitle>Made for another workspace</AlertTitle>
              <AlertDescription>
                You can use only its additions here. Check for duplicates.
              </AlertDescription>
            </Alert>
          )}
          {review.staged && (
            <Alert>
              <AlertTitle>You have an unsaved Career update</AlertTitle>
              <AlertDescription>
                Save or discard it before you select more suggestions.
              </AlertDescription>
            </Alert>
          )}
        </CareerProposalReviewPanel>
      );
      next = review.staged ? (
        <Button onClick={() => onOpenUpdate(id)}>Open Career update</Button>
      ) : (
        <Button
          disabled={busy || !review.counts.selected}
          onClick={() => onPrepare(id)}
        >
          {review.counts.selected
            ? `Prepare update (${review.counts.selected})`
            : "Prepare update"}
        </Button>
      );
    }
  }

  return (
    <AiStepDialog
      open={open}
      title={CAREER_AI_NAME}
      subtitle="Build, correct, or translate your Career details with an AI you already use."
      steps={steps}
      step={step}
      unavailable={
        proposals.loaded && !proposals.reviews.length && step !== "review"
          ? "review"
          : undefined
      }
      busy={busy}
      scrollRef={scroll}
      next={next}
      onStep={go}
      onClose={() => onFlow({ open: false })}
      overlay={
        <AlertDialog
          open={removing !== null}
          onOpenChange={(next) => {
            if (!next) setRemoving(null);
          }}
        >
          <AlertDialogContent initialFocus={keep}>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove these suggestions?</AlertDialogTitle>
              <AlertDialogDescription>
                {removing?.counts.remaining
                  ? `${removing.counts.remaining} ${removing.counts.remaining === 1 ? "suggestion has" : "suggestions have"} not been used. `
                  : ""}
                Saved Career details and any unsaved update stay.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel ref={keep}>Keep them</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  if (removing) void received.remove(removing);
                  setRemoving(null);
                }}
              >
                Remove suggestions
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      }
    >
      {panel}
    </AiStepDialog>
  );
}

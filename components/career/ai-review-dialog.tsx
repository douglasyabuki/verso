"use client";

import { FileText, Plus, Search } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { AgentReviewList } from "@/components/career/agent-reviews";
import { type AiStep, AiStepDialog } from "@/components/career/ai-step-dialog";
import { contentLanguageName } from "@/components/career/career-fields";
import {
  ProposalReviewPanel,
  proposalViews,
} from "@/components/career/proposal-review-panel";
import {
  ReviewSendPanel,
  ReviewSharePanel,
} from "@/components/career/resume-review-panels";
import { ProposalAddPanel } from "@/components/career/review-proposal-panels";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import type { useResumeReview } from "@/hooks/output/use-resume-review";
import type { Releases } from "@/hooks/releases/use-releases";
import { useLayoutCheck } from "@/hooks/review/use-layout-check";
import {
  type ProposalSelection,
  type ReceivedProposal,
  useProposalImport,
} from "@/hooks/review/use-proposal-import";
import {
  type ProposalTab,
  proposalTabs,
} from "@/lib/career/review-proposal-groups";
import type { CareerController } from "@/stores/career/controller";
import type { LivePreview } from "@/stores/output/live-preview";
import type { AgentReviewSummary } from "@/types-and-constants/agent-review";
import type {
  CareerDocument,
  CareerDraft,
  CareerResume,
  ResumeOutputTarget,
} from "@/types-and-constants/career";

export type AiReviewStep = "share" | "send" | "add" | "review";

/** One customer review, from choosing a resume to staging its suggestions. */
export type AiReviewFlow = {
  /** Identifies the session; a new one discards the imported proposal. */
  id: number;
  /** Null until a resume is chosen. */
  resumeId: string | null;
  workspaceId: string;
  generation: number;
  step: AiReviewStep;
  /** False while the customer works in an editor. */
  open: boolean;
  /** Closed for good; kept only until the closing animation finishes. */
  ended: boolean;
  /** Whether the resume picker covers the steps. */
  picking: boolean;
  /** Waiting for the customer to discard the proposal or keep reviewing. */
  leaving: AiReviewLeave | null;
  /** Suggestions from a connected AI app that this session reviews. */
  received?: ReceivedProposal;
};

/** Close the review, or replace it with another resume at a step. */
export type AiReviewLeave =
  | { kind: "close" }
  | {
      kind: "switch";
      resumeId: string | null;
      step: AiReviewStep;
      received?: ReceivedProposal;
    };

/** What discarding the current review would lose. */
export type ProposalStatus = {
  loaded: boolean;
  /** Suggestions that could still be staged. */
  pending: number;
  /** Pasted text that has not been read. */
  unread: boolean;
};

const steps: readonly AiStep<AiReviewStep>[] = [
  {
    id: "share",
    label: "Set up the review",
    description:
      "Choose what your AI reviews and what it receives. Nothing leaves Verso yet.",
  },
  {
    id: "send",
    label: "Give it to your AI",
    description:
      "Send the review to a connected AI app, or hand over the files or a link and ask for a JSON proposal.",
  },
  {
    id: "add",
    label: "Add the proposal",
    description:
      "Open suggestions from a connected AI app, or add the JSON your AI returned. Verso reads it in this browser.",
  },
  {
    id: "review",
    label: "Review and stage",
    description:
      "Select the suggestions you want and stage them one editor at a time. Then check the draft and Save in that editor.",
  },
];

/** List resumes with the current one first, filtered by name when there are many. */
function ResumePicker({
  resumes,
  currentId,
  onPick,
  onCreate,
}: {
  resumes: CareerResume[];
  currentId?: string;
  onPick: (resumeId: string) => void;
  onCreate: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  if (!resumes.length)
    return (
      <div className="flex flex-col items-start gap-3">
        <p>You need a resume before your AI can review it.</p>
        <Button onClick={onCreate}>
          <Plus aria-hidden="true" data-icon="inline-start" />
          Create resume
        </Button>
      </div>
    );
  const search = query.trim().toLocaleLowerCase();
  const nameOf = ({ name }: CareerResume) => name || "Untitled resume";
  const shown = [
    ...resumes.filter((resume) => resume.id === currentId),
    ...resumes.filter((resume) => resume.id !== currentId),
  ].filter((resume) => nameOf(resume).toLocaleLowerCase().includes(search));
  return (
    <>
      {resumes.length > 8 && (
        <Field>
          <FieldLabel htmlFor={id}>
            <Search className="size-4" aria-hidden="true" />
            Find a resume
          </FieldLabel>
          <Input
            id={id}
            appearance="utility"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </Field>
      )}
      <p role="status" className={shown.length ? "sr-only" : undefined}>
        {shown.length === 0
          ? "No resumes match."
          : `${shown.length} ${shown.length === 1 ? "resume" : "resumes"}`}
      </p>
      <ul aria-label="Resumes" className="flex flex-col gap-2">
        {shown.map((resume) => (
          <li key={resume.id}>
            <Button
              variant="outline"
              className="h-auto min-h-12 w-full justify-start gap-3 px-3 py-2 text-start whitespace-normal"
              onClick={() => onPick(resume.id)}
            >
              <FileText
                aria-hidden="true"
                className="resume-color text-(--resume-color)"
                data-resume-color={resume.color ?? "indigo"}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="wrap-anywhere">{nameOf(resume)}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {contentLanguageName(resume.language)}
                </span>
              </span>
              {resume.id === currentId && (
                <Badge variant="outline">Current</Badge>
              )}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Guide one review through sharing, handoff, import and staging.
 * @param props Flow state owned by the workspace, the pinned review, saved workspace and drafts, and staging callbacks.
 * @returns A Settings-sized dialog that keeps the imported proposal while it is set aside for an editor.
 * @example <AiReviewDialog flow={flow} onFlow={showFlow} review={review} … />
 */
export function AiReviewDialog({
  flow,
  statusRef,
  onFlow,
  onLeave,
  onClosed,
  review,
  releases,
  agents,
  onSuggestions,
  onSignIn,
  onIssue,
  onCreateResume,
  busy,
  notice,
  onStage,
  controller,
  preview,
  document,
  resume,
  currentResumeId,
  draft,
  baseline,
  openDraft,
  revision,
}: {
  flow: AiReviewFlow | null;
  /** Receives what discarding the review would lose, for guards outside it. */
  statusRef: RefObject<ProposalStatus>;
  onFlow: (change: Partial<AiReviewFlow>) => void;
  /** Leave for good; the proposal is discarded. */
  onLeave: (leave: AiReviewLeave) => void;
  /** The closing animation of an ended review finished. */
  onClosed: () => void;
  review: ReturnType<typeof useResumeReview>;
  releases: Releases | null;
  /** Connected AI apps; null for guests. */
  agents: AgentReviews | null;
  /** Open suggestions a connected app sent back. */
  onSuggestions: (review: AgentReviewSummary) => void;
  onSignIn?: () => void;
  onIssue: (target: ResumeOutputTarget) => void;
  onCreateResume: () => void;
  /** Staging runs; the dialog cannot be left. */
  busy: boolean;
  notice: string;
  onStage: (selection: ProposalSelection) => void;
  controller: CareerController;
  /** Renders selected Layout suggestions to count their pages. */
  preview: LivePreview;
  document: CareerDocument;
  /** The reviewed resume while it exists in the same workspace. */
  resume?: CareerResume;
  /** Resume open in the workspace, listed first in the picker. */
  currentResumeId?: string;
  draft?: CareerResume["overrides"];
  baseline?: CareerResume["overrides"];
  openDraft: CareerDraft | null;
  revision: number;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const open = flow?.open ?? false;
  const picking = !flow?.resumeId || flow.picking;
  const step = flow?.step ?? "share";
  const proposals = useProposalImport({
    sessionId: flow?.id ?? 0,
    received: flow?.received,
    open: open && !picking && step === "review",
    resumeId: flow?.resumeId ?? "",
    document,
    resume,
    draft,
    baseline,
    openDraft,
    findOriginal: review.findOriginal,
    onReady: () => onFlow({ step: "review" }),
    onStage,
  });
  const pageCheck = useLayoutCheck({
    controller,
    preview,
    document,
    resume,
    openDraft,
    rows: proposals.rows.filter(
      (row) => row.layout && proposals.selected.includes(row.index),
    ),
    confirmations: proposals.confirmed,
  });
  const loaded = proposals.proposal !== null;
  const { pending, unread } = proposals;
  const tabs = proposalTabs(
    proposals.rows,
    proposals.proposal?.questions?.length ?? 0,
    proposals.proposal?.design?.dimensions.length ?? null,
  );
  // Each proposal opens on the first editor with something to stage, then stays put.
  const [picked, setPicked] = useState<{
    proposal: typeof proposals.proposal;
    tab: ProposalTab | null;
  }>({ proposal: null, tab: null });
  const tab = tabs.some(({ id }) => id === picked.tab) ? picked.tab : null;
  if (picked.proposal !== proposals.proposal || (tabs.length && !tab))
    setPicked({
      proposal: proposals.proposal,
      tab: (tabs.find(({ ready }) => ready) ?? tabs[0])?.id ?? null,
    });
  useEffect(() => {
    statusRef.current = { loaded, pending, unread };
  }, [statusRef, loaded, pending, unread]);

  /** Ask first when the customer would lose suggestions or pasted text. */
  const leave = (next: AiReviewLeave) => {
    if (busy) return;
    if (pending || unread) onFlow({ leaving: next });
    else onLeave(next);
  };
  const close = () => leave({ kind: "close" });
  const restart = () =>
    review.view.kind === "invalid" && review.view.reason === "records-deleted"
      ? review.open(flow!.resumeId!, flow!.id)
      : leave({
          kind: "switch",
          resumeId:
            document.resumes.find(({ id }) => id === flow?.resumeId)?.id ??
            null,
          step: "share",
        });
  const available = Boolean(resume);
  const go = (next: AiReviewStep) => onFlow({ step: next });

  const answered =
    agents?.state.connections?.reviews.filter(
      ({ proposal, resumeId }) => proposal && resumeId === flow?.resumeId,
    ) ?? [];
  const received = flow?.received;
  const newer =
    received &&
    answered.find(
      ({ id, proposal }) =>
        id === received.id && proposal!.number > received.number,
    );

  let panel: ReactNode;
  let next: ReactNode;
  if (picking)
    panel = (
      <ResumePicker
        resumes={document.resumes}
        currentId={currentResumeId}
        onCreate={onCreateResume}
        onPick={(resumeId) => {
          if (resumeId === flow?.resumeId && available)
            onFlow({ picking: false, ...(loaded && { step: "review" }) });
          else leave({ kind: "switch", resumeId, step: "share" });
        }}
      />
    );
  else if (step === "share") {
    panel = (
      <ReviewSharePanel
        review={review}
        linkOption={Boolean(releases || onSignIn)}
        onIssue={onIssue}
        onRestart={restart}
      />
    );
    next = (
      <Button
        disabled={review.view.kind === "review" && !!review.view.setupIssue}
        onClick={() => go("send")}
      >
        Continue
      </Button>
    );
  } else if (step === "send") {
    panel = (
      <ReviewSendPanel
        review={review}
        releases={releases}
        agents={agents}
        onSuggestions={onSuggestions}
        onIssue={onIssue}
        onSignIn={onSignIn}
        onChangeSetup={() => go("share")}
        onRestart={restart}
      />
    );
    next = <Button onClick={() => go("add")}>I have the proposal</Button>;
  } else if (step === "add") {
    panel = (
      <>
        {agents && (
          <AgentReviewList
            agents={agents}
            reviews={answered}
            label="Suggestions from connected AI apps"
            onOpen={available ? onSuggestions : undefined}
          />
        )}
        <ProposalAddPanel proposals={proposals} available={available} />
      </>
    );
    next = (
      <Button
        disabled={
          !available ||
          proposals.reading ||
          proposals.readingOriginal ||
          (!loaded && !unread)
        }
        onClick={() => (unread ? proposals.readText() : go("review"))}
      >
        Review suggestions
      </Button>
    );
  } else {
    panel = (
      <>
        {newer && (
          <Alert>
            <AlertTitle>Newer suggestions from {newer.appName}</AlertTitle>
            <AlertDescription>
              You’re reviewing an earlier set. Changes you already staged stay
              in their editors.
            </AlertDescription>
            <Button
              className="justify-self-start"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() => onSuggestions(newer)}
            >
              Review the newer ones
            </Button>
          </Alert>
        )}
        <ProposalReviewPanel
          proposals={proposals}
          pageCheck={pageCheck}
          tabs={tabs}
          tab={tab}
          onTab={(next) => {
            setPicked({ proposal: proposals.proposal, tab: next });
            if (scroll.current) scroll.current.scrollTop = 0;
          }}
          available={available}
          busy={busy}
          notice={notice}
          revision={revision}
          onAddOriginal={() => go("add")}
        />
      </>
    );
    if (tab && tab !== "questions" && tab !== "assessment" && tab !== "other") {
      const { label, icon: Icon } = proposalViews[tab];
      next = (
        <Button
          disabled={busy || !proposals.stageable(tab)}
          onClick={() => proposals.stage(tab)}
        >
          <Icon aria-hidden="true" data-icon="inline-start" />
          Stage selected in {label}
        </Button>
      );
    }
  }

  return (
    <AiStepDialog
      open={open}
      title="Review a resume with AI"
      subtitle={
        picking
          ? "Get suggestions for a saved resume from an AI you already use."
          : resume
            ? `${resume.name || "Untitled resume"} · ${contentLanguageName(resume.language)}`
            : "Resume unavailable"
      }
      headerAction={
        !picking && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => onFlow({ picking: true })}
          >
            Change resume
          </Button>
        )
      }
      steps={steps}
      step={step}
      unavailable={loaded ? undefined : "review"}
      intro={
        picking
          ? {
              label: "Choose a resume",
              description: "Your AI reviews one saved resume at a time.",
            }
          : undefined
      }
      busy={busy}
      scrollRef={scroll}
      next={next}
      onStep={go}
      onClose={close}
      onClosed={onClosed}
      overlay={
        <AlertDialog
          open={Boolean(flow?.leaving)}
          onOpenChange={(next) => {
            if (!next) onFlow({ leaving: null });
          }}
        >
          <AlertDialogContent initialFocus={keep}>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard this proposal?</AlertDialogTitle>
              <AlertDialogDescription>
                {pending
                  ? `${pending === 1 ? "1 suggestion has" : `${pending} suggestions have`} not been staged. Changes you already staged stay in their editors.`
                  : "The text you pasted has not been added yet."}
                {pending > 0 &&
                  received &&
                  ` Verso keeps the suggestions from your AI app until ${new Date(received.keptUntil).toLocaleString()}, so you can open them again.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel ref={keep}>Keep reviewing</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  if (flow?.leaving) onLeave(flow.leaving);
                }}
              >
                {flow?.leaving?.kind === "switch"
                  ? "Discard and continue"
                  : "Discard and close"}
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

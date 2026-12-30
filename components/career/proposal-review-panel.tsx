"use client";

import {
  ClipboardCheck,
  ClipboardList,
  type LucideIcon,
  MessageCircleQuestionMark,
  UserPen,
} from "lucide-react";
import { useId } from "react";

import { CareerImpactReview } from "@/components/career/career-impact-review";
import { DesignReviewPanel } from "@/components/career/design-review";
import { ProposalCard } from "@/components/career/proposal-card";
import { resumeViews } from "@/components/career/resume-workspace";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DisclosureChevron,
  DisclosureLabel,
  disclosureTriggerClassName,
} from "@/components/ui/disclosure";
import { Field, FieldLabel } from "@/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LayoutCheck } from "@/hooks/review/use-layout-check";
import type { ProposalImport } from "@/hooks/review/use-proposal-import";
import type { ProposalRow } from "@/lib/career/review-proposal";
import {
  groupProposalRows,
  type ProposalEditor,
  proposalEditor,
  type ProposalTab,
  type proposalTabs,
} from "@/lib/career/review-proposal-groups";

type TabView = { label: string; icon: LucideIcon };

/** Reuse a resume page's label and icon, so its tab matches the sidebar. */
const resumeView = (page: (typeof resumeViews)[number][0]): TabView => {
  const [, label, icon] = resumeViews.find(([id]) => id === page)!;
  return { label, icon };
};

export const proposalViews: Record<ProposalTab, TabView> = {
  wording: resumeView("resume-wording"),
  content: resumeView("resume-content"),
  layout: resumeView("resume-layout"),
  career: { label: "Career details", icon: UserPen },
  other: { label: "Other", icon: ClipboardList },
  assessment: { label: "Assessment", icon: ClipboardCheck },
  questions: { label: "Questions", icon: MessageCircleQuestionMark },
};

/** Select or clear a list of suggestions, and count what is chosen. */
function SelectAll({
  rows,
  label,
  proposals,
  busy,
  blockedBy,
}: {
  rows: ProposalRow[];
  label: string;
  proposals: ProposalImport;
  busy: boolean;
  blockedBy?: string;
}) {
  const id = useId();
  const { total, chosen, available, unconfirmed } = proposals.progress(rows);
  const all = available > 0 && chosen >= available;
  return (
    // The offset cancels the scroll area's 4px top padding.
    <div className="sticky -top-1.25 z-10 -mx-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b bg-popover px-5 py-2">
      <Field orientation="horizontal" className="w-auto">
        <Checkbox
          id={id}
          checked={all}
          indeterminate={!all && chosen > 0}
          aria-describedby={blockedBy}
          disabled={
            busy ||
            Boolean(blockedBy) ||
            !proposals.languageReady ||
            (available === 0 && chosen === 0)
          }
          onCheckedChange={(checked) => proposals.selectAll(rows, checked)}
        />
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
      </Field>
      <p role="status" className="text-xs text-muted-foreground tabular-nums">
        {chosen} of {total} selected
        {unconfirmed > 0 &&
          ` · ${unconfirmed} ${unconfirmed === 1 ? "needs" : "need"} confirmation`}
      </p>
    </div>
  );
}

/** Count the pages of the selected Layout suggestions before staging them. */
function PageCheck({
  pageCheck: { state, check },
  busy,
}: {
  pageCheck: LayoutCheck;
  busy: boolean;
}) {
  const id = useId();
  const checking = state.kind === "checking";
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col items-start gap-2 rounded-xl border p-4"
    >
      <h3 id={`${id}-heading`} className="font-medium">
        Page count with your selection
      </h3>
      <p id={`${id}-note`} className="text-muted-foreground">
        Includes only the selected Layout suggestions and your current layout.
        Wording and content suggestions can also change the page count.
      </p>
      <Button
        variant="outline"
        size="sm"
        aria-describedby={`${id}-note`}
        // Stays focusable, so focus is not lost while the check runs.
        focusableWhenDisabled
        disabled={busy || checking || !check}
        onClick={() => check?.()}
      >
        {checking ? "Checking…" : "Check page count"}
      </Button>
      <div role="status">
        {state.kind === "ready" && (
          <>
            <p className="font-medium">
              {state.pages} {state.pages === 1 ? "page" : "pages"}
              {state.pages === state.before
                ? ", no change"
                : `, was ${state.before}`}
            </p>
            {state.split.length > 0 && (
              <p className="wrap-anywhere text-muted-foreground">
                Continues on another page: {state.split.join(", ")}
              </p>
            )}
          </>
        )}
      </div>
      {state.kind === "failed" && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
    </section>
  );
}

/** List one editor's suggestions by what can be done with them. */
function ProposalTabPanel({
  id,
  proposals,
  pageCheck,
  busy,
}: {
  id: ProposalEditor | "other";
  proposals: ProposalImport;
  pageCheck: LayoutCheck;
  busy: boolean;
}) {
  const prefix = useId();
  const { careerScope, batch } = proposals;
  const { ready, manual, blocked } = groupProposalRows(
    proposals.rows.filter((row) => proposalEditor(row) === id),
    proposals.selected,
  );
  const scopes = [...new Set(ready.map((row) => row.career?.scope))];
  const card = (row: ProposalRow, blockedBy?: string) => (
    <ProposalCard
      key={row.index}
      row={row}
      proposals={proposals}
      busy={busy}
      blockedBy={blockedBy}
    />
  );
  return (
    <>
      {id === "content" && Boolean(batch?.issues.size) && (
        <Alert variant="attention">
          <AlertTitle>Some selected suggestions don’t work together</AlertTitle>
          <AlertDescription>
            Check the messages on the selected suggestions. Clear one that
            conflicts, or select the one it needs.
          </AlertDescription>
        </Alert>
      )}
      {id !== "career" && ready.length > 0 && (
        <div
          role="group"
          aria-labelledby={`${prefix}-ready`}
          className="flex flex-col gap-3"
        >
          <SelectAll
            rows={ready}
            label="Select all"
            proposals={proposals}
            busy={busy}
          />
          {id === "layout" && <PageCheck pageCheck={pageCheck} busy={busy} />}
          <h3 id={`${prefix}-ready`} className="font-medium">
            Ready to stage
          </h3>
          {ready.map((row) => card(row))}
        </div>
      )}
      {id === "career" &&
        scopes.map((scope, index) => {
          const own = ready.filter((row) => row.career?.scope === scope);
          const editor = own[0].career?.editor ?? "Unavailable records";
          const scopeId = `${prefix}-scope-${index}`;
          const blockedBy =
            careerScope && careerScope !== scope ? scopeId : undefined;
          return (
            <div
              key={scope ?? ""}
              role="group"
              aria-label={editor}
              className="flex flex-col gap-3"
            >
              <SelectAll
                rows={own}
                label={`Select all in ${editor}`}
                proposals={proposals}
                busy={busy}
                blockedBy={blockedBy}
              />
              {blockedBy && (
                <p id={scopeId} className="text-muted-foreground">
                  Stage or clear the selected edits in another Career details
                  editor first.
                </p>
              )}
              {own.map((row) => card(row, blockedBy))}
              {scope && scope === careerScope && (
                <CareerImpactReview
                  editor={editor}
                  impact={proposals.impact}
                  error={proposals.impactError}
                  confirmed={proposals.impactConfirmed}
                  busy={busy}
                  onConfirm={proposals.confirmImpact}
                />
              )}
            </div>
          );
        })}
      {manual.length > 0 && (
        <div
          role="group"
          aria-labelledby={`${prefix}-manual`}
          className="flex flex-col gap-3"
        >
          <h3 id={`${prefix}-manual`} className="font-medium">
            Apply by hand ({manual.length})
          </h3>
          {manual.map((row) => card(row))}
        </div>
      )}
      {blocked.length > 0 && (
        <Collapsible defaultOpen={ready.length === 0}>
          <CollapsibleTrigger
            render={
              <Button variant="ghost" className={disclosureTriggerClassName} />
            }
          >
            <DisclosureChevron />
            <DisclosureLabel>
              Can’t be staged now ({blocked.length})
            </DisclosureLabel>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="flex flex-col gap-3 px-px pt-3 pb-px">
              {blocked.map((row) => card(row))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}

/** Review a proposal one editor at a time.
 * @param props Imported proposal, the page count check, its tabs, the current tab, and the last staging notice.
 * @returns Notices for the whole proposal, then one tab per editor and one each for the agent's design assessment and questions.
 * @example <ProposalReviewPanel proposals={proposals} pageCheck={pageCheck} tabs={tabs} tab="wording" onTab={setTab} available busy={false} notice="" revision={3} onAddOriginal={open} />
 */
export function ProposalReviewPanel({
  proposals,
  pageCheck,
  tabs,
  tab,
  onTab,
  available,
  busy,
  notice,
  revision,
  onAddOriginal,
}: {
  proposals: ProposalImport;
  pageCheck: LayoutCheck;
  tabs: ReturnType<typeof proposalTabs>;
  tab: ProposalTab | null;
  onTab: (tab: ProposalTab) => void;
  available: boolean;
  busy: boolean;
  /** Why the last staging attempt stopped. */
  notice: string;
  revision: number;
  onAddOriginal: () => void;
}) {
  const id = useId();
  const { proposal, language, languageReady } = proposals;
  const picked = new Set(
    proposals.rows
      .filter(({ index }) => proposals.selected.includes(index))
      .map(proposalEditor),
  );
  return (
    <>
      {!available && (
        <p role="alert">This resume or workspace is no longer available.</p>
      )}
      {notice && (
        <Alert variant="attention">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {available && proposals.missingOriginal && (
        <Alert role="note" className="flex flex-wrap items-center gap-2">
          <AlertDescription className="min-w-0 flex-1 basis-60">
            Add the original review JSON to stage{" "}
            {proposals.focused
              ? "these suggestions."
              : "suggestions outside Wording."}
          </AlertDescription>
          <Button variant="outline" size="sm" onClick={onAddOriginal}>
            Add original JSON
          </Button>
        </Alert>
      )}
      {available && proposal && (
        <>
          {proposal.language && !languageReady && (
            <Alert variant="attention">
              <AlertDescription>
                Proposal language {proposal.language} must match the resume’s
                full tag, {language}.
              </AlertDescription>
            </Alert>
          )}
          {!proposal.language && (
            <Field orientation="horizontal">
              <Checkbox
                id={`${id}-language`}
                checked={languageReady}
                disabled={busy}
                onCheckedChange={proposals.confirmLanguage}
              />
              <FieldLabel htmlFor={`${id}-language`}>
                I confirm the proposed wording is for {language}
              </FieldLabel>
            </Field>
          )}
          {proposals.rows.length === 0 && <p>No edits in this proposal.</p>}
          {tab && (
            <Tabs
              value={tab}
              onValueChange={(value) => onTab(value as ProposalTab)}
              className="min-w-0 gap-4"
            >
              {/* Leaves room for the active line below the scrolling row. */}
              <div className="-mx-5 shrink-0 overflow-x-auto px-5 pb-1.5">
                <TabsList variant="line" aria-label="Suggestions by editor">
                  {tabs.map(({ id, count }) => {
                    const { label, icon: Icon } = proposalViews[id];
                    return (
                      <TabsTrigger key={id} value={id} disabled={busy}>
                        <Icon aria-hidden="true" data-icon="inline-start" />
                        {label}
                        <span className="text-xs font-normal text-muted-foreground tabular-nums">
                          {count}
                        </span>
                        {id !== "questions" &&
                          id !== "assessment" &&
                          picked.has(id) && (
                            <>
                              <span
                                aria-hidden="true"
                                className="size-1.5 rounded-full bg-primary"
                              />
                              <span className="sr-only">, has selections</span>
                            </>
                          )}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              </div>
              {tabs.map(({ id }) => (
                <TabsContent
                  key={id}
                  value={id}
                  className="flex min-w-0 flex-col gap-5"
                >
                  {id === "questions" ? (
                    <>
                      <p className="text-muted-foreground">
                        Your AI’s open questions and recommendations. Answer
                        questions in your AI, then add its updated proposal.
                        Make any Career details changes yourself.
                      </p>
                      <ul className="flex flex-col gap-2">
                        {proposal.questions?.map((question, index) => (
                          <li
                            key={index}
                            className="rounded-lg border p-3 wrap-anywhere whitespace-pre-wrap"
                          >
                            {question}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : id === "assessment" ? (
                    proposal.design && (
                      <DesignReviewPanel design={proposal.design} />
                    )
                  ) : (
                    <ProposalTabPanel
                      id={id}
                      proposals={proposals}
                      pageCheck={pageCheck}
                      busy={busy}
                    />
                  )}
                </TabsContent>
              ))}
            </Tabs>
          )}
          <p className="text-xs wrap-anywhere text-muted-foreground">
            Review {proposal.reviewId} · Base revision {proposal.baseRevision} ·
            Saved revision {revision} · Resume language {language}
          </p>
        </>
      )}
    </>
  );
}

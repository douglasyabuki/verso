"use client";

import {
  ContactRound,
  MessageSquareText,
  Settings,
  Sparkles,
} from "lucide-react";

import { suggestionCount } from "@/components/career/agent-reviews";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { AgentReviewSummary } from "@/types-and-constants/agent-review";

/** AI actions for the utility rail or the mobile sidebar footer.
 * @param props Placement, the actions that open the resume review, Career details, and Settings › AI, with the suggestions still waiting.
 * @returns The AI button, marked while suggestions wait, and its menu.
 * @example <AiMenu side="right" onReview={openAiReview} onCareer={openCareerAi} careerSuggestions={0} suggestions={ready} onSuggestions={open} onSettings={openAiSettings} />
 */
export function AiMenu({
  side,
  onReview,
  onCareer,
  careerSuggestions,
  suggestions,
  onSuggestions,
  onSettings,
}: {
  side: "right" | "top";
  onReview: () => void;
  onCareer: () => void;
  /** Career details suggestions left to review. */
  careerSuggestions: number;
  suggestions: AgentReviewSummary[];
  onSuggestions: (review: AgentReviewSummary) => void;
  onSettings: () => void;
}) {
  const waiting = suggestions.length > 0 || careerSuggestions > 0;
  const label = waiting ? "AI, suggestions ready" : "AI";
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={label}
                  className="relative"
                />
              }
            />
          }
        >
          <Sparkles aria-hidden="true" />
          {waiting && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 size-2 rounded-full bg-primary"
            />
          )}
        </TooltipTrigger>
        <TooltipContent side={side}>{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side={side} align="start" className="max-w-72">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onReview}>
            <Sparkles aria-hidden="true" />
            Review with your AI
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onCareer}>
            <ContactRound aria-hidden="true" />
            <span className="min-w-0">
              Manage Career details with your AI
              {careerSuggestions > 0 && (
                <span className="block text-xs text-muted-foreground">
                  {suggestionCount(careerSuggestions)} left to review
                </span>
              )}
            </span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {suggestions.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Suggestions ready</DropdownMenuLabel>
              {suggestions.map((review) => (
                <DropdownMenuItem
                  key={review.id}
                  onClick={() => onSuggestions(review)}
                >
                  <MessageSquareText aria-hidden="true" />
                  <span className="min-w-0 wrap-anywhere">
                    {review.resumeName || "Untitled resume"}
                    <span className="block text-xs text-muted-foreground">
                      {suggestionCount(review.proposal?.edits ?? 0)} from{" "}
                      {review.appName}
                    </span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onSettings}>
            <Settings aria-hidden="true" />
            AI settings
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

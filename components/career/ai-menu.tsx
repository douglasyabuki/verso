"use client";

import { MessageSquareText, Settings, Sparkles } from "lucide-react";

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
 * @param props Placement, the action that opens the resume review, suggestions waiting from connected apps, and the action that opens Settings › AI.
 * @returns The AI button, marked while suggestions wait, and its menu.
 * @example <AiMenu side="right" onReview={openAiReview} suggestions={ready} onSuggestions={open} onSettings={openAiSettings} />
 */
export function AiMenu({
  side,
  onReview,
  suggestions,
  onSuggestions,
  onSettings,
}: {
  side: "right" | "top";
  onReview: () => void;
  suggestions: AgentReviewSummary[];
  onSuggestions: (review: AgentReviewSummary) => void;
  onSettings: () => void;
}) {
  const label = suggestions.length ? "AI, suggestions ready" : "AI";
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
          {suggestions.length > 0 && (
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

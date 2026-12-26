"use client";

import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** AI actions for the utility rail or the mobile sidebar footer.
 * @param props Placement and the action that opens the resume review.
 * @returns The AI button and its menu.
 * @example <AiMenu side="right" onReview={openAiReview} />
 */
export function AiMenu({
  side,
  onReview,
}: {
  side: "right" | "top";
  onReview: () => void;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" aria-label="AI" />}
            />
          }
        >
          <Sparkles aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side={side}>AI</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side={side} align="start">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onReview}>
            <Sparkles aria-hidden="true" />
            Review with your AI
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

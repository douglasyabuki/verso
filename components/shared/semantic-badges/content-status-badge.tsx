import { Archive, EyeOff, Minus } from "lucide-react";

import {
  type BadgeAppearance,
  SemanticBadge,
} from "@/components/shared/semantic-badges/semantic-badge";

const contentStates = {
  archived: { label: "Archived", icon: Archive, variant: "secondary" },
  "archived-omitted": {
    label: "Archived · hidden from resumes",
    icon: Archive,
    variant: "outline",
  },
  "section-hidden": {
    label: "Hidden from this resume",
    icon: EyeOff,
    variant: "outline",
  },
  "optional-empty": {
    label: "Optional field empty",
    icon: Minus,
    variant: "outline",
  },
} satisfies Record<string, BadgeAppearance>;

export function ContentStatusBadge({
  state,
  iconOnly,
  className,
}: {
  state: keyof typeof contentStates;
  iconOnly?: boolean;
  className?: string;
}) {
  return (
    <SemanticBadge
      appearance={contentStates[state]}
      iconOnly={iconOnly}
      className={className}
    />
  );
}

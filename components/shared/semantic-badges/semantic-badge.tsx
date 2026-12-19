import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { InfoHint } from "@/components/ui/info-hint";

export type BadgeAppearance = {
  label: string;
  description?: string;
  icon?: LucideIcon;
  variant: "attention" | "success" | "destructive" | "outline" | "secondary";
};

type LayoutProps = { className?: string };

export function SemanticBadge({
  appearance: { label, description, icon: Icon, variant },
  iconOnly = false,
  className,
}: LayoutProps & {
  appearance: BadgeAppearance;
  /** Show only the icon; the label stays available to assistive technology and on hover. */
  iconOnly?: boolean;
}) {
  if (iconOnly && Icon)
    return (
      <Badge
        variant={variant}
        title={label}
        className={cn("size-5 p-0", className)}
      >
        <Icon aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </Badge>
    );
  return (
    <Badge variant={variant} className={className}>
      {Icon && (
        <Icon
          data-icon="inline-start"
          aria-hidden="true"
          className="shrink-0"
        />
      )}
      {label}
      {description && (
        <InfoHint label={label} variant="badge">
          {description}
        </InfoHint>
      )}
    </Badge>
  );
}

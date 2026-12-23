import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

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
  layout,
  className,
}: LayoutProps & {
  appearance: BadgeAppearance;
  /** Show only the icon; the label stays available to assistive technology and on hover. */
  iconOnly?: boolean;
  /** Use `wrap` when the label may not fit on one line. */
  layout?: ComponentProps<typeof Badge>["layout"];
}) {
  if (iconOnly && Icon)
    return (
      <Badge
        variant={variant}
        title={label}
        layout="icon"
        className={className}
      >
        <Icon aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </Badge>
    );
  return (
    <Badge variant={variant} layout={layout} className={className}>
      {Icon && <Icon data-icon="inline-start" aria-hidden="true" />}
      {label}
      {description && (
        <InfoHint label={label} variant="badge">
          {description}
        </InfoHint>
      )}
    </Badge>
  );
}

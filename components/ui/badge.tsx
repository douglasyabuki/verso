import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const labelPadding =
  "px-2 py-px has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5";

const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent text-xs/4 font-medium tracking-normal transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3! [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        secondary:
          "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        attention: "bg-attention text-attention-foreground",
        success: "bg-success text-success-foreground",
        destructive:
          "bg-destructive/10 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a]:hover:bg-destructive/20",
        outline:
          "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost:
          "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      layout: {
        default: `${labelPadding} h-5 whitespace-nowrap`,
        wrap: `${labelPadding} min-h-5 max-w-full whitespace-normal`,
        icon: "size-5",
        compact: `${labelPadding} h-5 whitespace-nowrap max-sm:size-5 max-sm:p-0!`,
      },
    },
    defaultVariants: {
      variant: "default",
      layout: "default",
    },
  },
);

/** Compact status or metadata label with one shared size, type style, icon size, and gap.
 * @param props Color variant and layout: `wrap` for long labels, `icon` for an icon alone, `compact` for an icon alone on narrow screens.
 * @returns A badge; mark a leading icon with `data-icon="inline-start"`.
 * @example <Badge variant="outline"><Lock data-icon="inline-start" />Private</Badge>
 */
function Badge({
  className,
  variant = "default",
  layout = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant, layout }), className),
      },
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

/** Decorative on/off dot that leads a badge label; the label must state the status.
 * @param props Whether the described item is active.
 * @returns A green dot when active, otherwise a muted one.
 * @example <Badge variant="outline"><BadgeDot active={false} />Inactive</Badge>
 */
function BadgeDot({ active }: { active: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-icon="inline-start"
      className="flex size-3 shrink-0 items-center justify-center"
    >
      <span
        className={cn(
          "size-2 rounded-full",
          active ? "bg-status-active" : "bg-muted-foreground/60",
        )}
      />
    </span>
  );
}

export { Badge, BadgeDot, badgeVariants };

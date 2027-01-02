"use client";

import { ArrowLeft, X } from "lucide-react";
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { SidebarSelection } from "@/components/ui/sidebar-selection";

export type AiStep<Id extends string> = {
  id: Id;
  label: string;
  description: string;
};

/** Present the numbered steps of working with an AI in a Settings-sized dialog.
 * @param props Dialog title, steps with the current one, its content, and the actions of its footer.
 * @returns A dialog that focuses the step heading and returns to the top on each step.
 * @example <AiStepDialog open title="Review a resume with AI" steps={steps} step="share" onStep={go} onClose={close}>…</AiStepDialog>
 */
export function AiStepDialog<Id extends string>({
  open,
  title,
  subtitle,
  headerAction,
  steps,
  step,
  unavailable,
  intro,
  busy = false,
  scrollRef,
  next,
  onStep,
  onClose,
  onClosed,
  overlay,
  children,
}: {
  open: boolean;
  title: string;
  subtitle: string;
  headerAction?: ReactNode;
  steps: readonly AiStep<Id>[];
  step: Id;
  /** Step that cannot be opened yet. */
  unavailable?: Id;
  /** Replaces the steps, for a choice that comes before them. */
  intro?: { label: string; description: string };
  /** Work runs; the dialog cannot be left. */
  busy?: boolean;
  /** Scrolling step content. */
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Primary action of the step. */
  next?: ReactNode;
  onStep: (step: Id) => void;
  onClose: () => void;
  onClosed?: () => void;
  /** Nested confirmation. */
  overlay?: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const index = steps.findIndex(({ id }) => id === step);
  const { label, description } = intro ?? steps[index];
  const view = intro ? "intro" : step;
  useLayoutEffect(() => {
    if (!open) return;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [open, view, scrollRef]);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
    >
      <DialogContent
        className="flex h-[min(760px,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 data-[size=default]:max-w-5xl data-[size=default]:sm:max-w-5xl"
        initialFocus={heading}
      >
        <header className="flex shrink-0 items-center gap-3 border-b px-5 py-3">
          <div className="min-w-0 flex-1">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="text-xs" render={<div />}>
              <span className="block truncate">{subtitle}</span>
            </DialogDescription>
          </div>
          {headerAction}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </header>
        <SidebarProvider
          keyboardShortcut={false}
          className="min-h-0 flex-1 flex-col overflow-hidden md:flex-row"
          style={{ "--sidebar-width": "220px" } as React.CSSProperties}
        >
          {!intro && (
            <Sidebar
              collapsible="none"
              className="h-auto w-full shrink-0 border-b md:h-full md:w-(--sidebar-width) md:border-e md:border-b-0"
            >
              <SidebarContent className="overflow-visible">
                <SidebarGroup>
                  <SidebarGroupContent>
                    <nav aria-label="Review steps">
                      <SidebarSelection>
                        <SidebarMenu className="grid grid-cols-2 gap-1 md:flex md:flex-col">
                          {steps.map(({ id, label }, position) => (
                            <SidebarMenuItem key={id}>
                              <SidebarMenuButton
                                isActive={id === step}
                                aria-current={id === step ? "step" : undefined}
                                aria-controls="ai-review-panel"
                                title={label}
                                disabled={busy || id === unavailable}
                                onClick={() => onStep(id)}
                              >
                                <span
                                  aria-hidden="true"
                                  className="text-muted-foreground tabular-nums"
                                >
                                  {position + 1}
                                </span>
                                <span>{label}</span>
                              </SidebarMenuButton>
                            </SidebarMenuItem>
                          ))}
                        </SidebarMenu>
                      </SidebarSelection>
                    </nav>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
            </Sidebar>
          )}
          <section
            id="ai-review-panel"
            aria-labelledby="ai-review-heading"
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <header className="shrink-0 px-5 py-4">
              <h2
                ref={heading}
                tabIndex={-1}
                id="ai-review-heading"
                className="text-base font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {label}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {description}
              </p>
            </header>
            <div
              ref={scrollRef}
              className="app-scrollbar relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-1 pb-5 text-sm"
            >
              {children}
            </div>
            {!intro && (
              <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/50 px-5 py-3">
                {index > 0 && (
                  <Button
                    variant="outline"
                    className="me-auto"
                    disabled={busy}
                    onClick={() => onStep(steps[index - 1].id)}
                  >
                    <ArrowLeft aria-hidden="true" data-icon="inline-start" />
                    Back
                  </Button>
                )}
                {next}
              </footer>
            )}
          </section>
        </SidebarProvider>
        {overlay}
      </DialogContent>
    </Dialog>
  );
}

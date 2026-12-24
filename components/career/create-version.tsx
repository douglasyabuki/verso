import { type SyntheticEvent, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { QuickAction } from "@/components/ui/quick-actions";
import { toast } from "@/components/ui/toast";
import {
  singleLine,
  suggestedVersionTitle,
} from "@/lib/career/version-details";
import {
  VERSION_BLOCKED,
  VERSION_CHANGED,
  VERSION_EMPTY,
} from "@/lib/career/versions";
import { errorMessage } from "@/lib/error-message";
import type { CareerController } from "@/stores/career/controller";
import type { LivePreview } from "@/stores/output/live-preview";
import { VERSION_DETAIL_LIMITS } from "@/types-and-constants/versions";

/** Title and capture the saved resume as a private version, with progress and retry in a dialog and success in a toast.
 * @param props Version owner, preview coordinator, saved resume, the unsaved-changes guard, the create command, and the ID of the visible text explaining a disabled command.
 * @returns The Create version button and its dialog. An entered title survives a failed attempt, even after closing the dialog.
 * @example <CreateVersion controller={controller} preview={preview} resume={resume} guard={guard} action={createVersionAction(false, null)} />
 */
export function CreateVersion({
  controller,
  preview,
  resume,
  guard,
  action,
  reasonId,
}: {
  controller: CareerController;
  preview: LivePreview;
  resume: { id: string; name: string };
  guard: (action: () => void) => void;
  action: Omit<QuickAction, "onSelect">;
  reasonId?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<{
    phase: "form" | "pending" | "error";
    message: string;
  }>({ phase: "form", message: "" });
  const { phase, message } = status;
  const busy = phase === "pending";
  const start = () => {
    // A failed attempt keeps its title for the next one.
    if (phase !== "error")
      setTitle(suggestedVersionTitle(resume.name, new Date()));
    setStatus({ phase: "form", message: "" });
    setOpen(true);
  };
  const create = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (!open || busy || !singleLine(title)) return;
    const progress = (message: string) =>
      setStatus({ phase: "pending", message });
    progress("Preparing the saved PDF…");
    try {
      const created = await controller.createVersion(
        resume.id,
        preview,
        progress,
        title,
      );
      setStatus({ phase: "form", message: "" });
      setOpen(false);
      toast.add({ type: "success", ...created });
    } catch (error) {
      setStatus({ phase: "error", message: errorMessage(error) });
    }
  };
  // Retrying cannot help until the saved resume is reviewed again.
  const refused =
    phase === "error" &&
    [VERSION_BLOCKED, VERSION_CHANGED, VERSION_EMPTY].includes(message);
  const Icon = action.icon;
  return (
    <>
      <Button
        disabled={busy || action.disabled}
        aria-describedby={action.disabled && action.hint ? reasonId : undefined}
        onClick={() => guard(start)}
      >
        <Icon data-icon="inline-start" />
        {action.label}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !busy) setOpen(false);
        }}
      >
        <DialogContent>
          <form className="contents" onSubmit={(event) => void create(event)}>
            <DialogHeader>
              <DialogTitle>Create version</DialogTitle>
              <DialogDescription role={phase === "error" ? "alert" : "status"}>
                {message ||
                  "Keeps this resume’s saved content and PDF as they are now. The title is private and can be changed later."}
              </DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor={`${id}-title`}>Version title</FieldLabel>
              <Input
                id={`${id}-title`}
                value={title}
                readOnly={busy}
                required
                maxLength={VERSION_DETAIL_LIMITS.title}
                autoComplete="off"
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                {phase === "error" ? "Close" : "Cancel"}
              </Button>
              {!refused && (
                <Button type="submit" disabled={busy || !singleLine(title)}>
                  {phase === "error" ? "Retry" : "Create version"}
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { QuickAction } from "@/components/ui/quick-actions";
import {
  VERSION_BLOCKED,
  VERSION_CHANGED,
  VERSION_EMPTY,
} from "@/lib/career/versions";
import { errorMessage } from "@/lib/error-message";
import type { CareerController } from "@/stores/career/controller";
import type { LivePreview } from "@/stores/output/live-preview";

/** Capture the saved resume as a private version, with progress and retry in a dialog.
 * @param props Version owner, preview coordinator, resume, the unsaved-changes guard, the create command, and the ID of the visible text explaining a disabled command.
 * @returns The Create version button and its dialog.
 * @example <CreateVersion controller={controller} preview={preview} resumeId={id} guard={guard} action={createVersionAction(false, null)} />
 */
export function CreateVersion({
  controller,
  preview,
  resumeId,
  guard,
  action,
  reasonId,
}: {
  controller: CareerController;
  preview: LivePreview;
  resumeId: string;
  guard: (action: () => void) => void;
  action: Omit<QuickAction, "onSelect">;
  reasonId?: string;
}) {
  const [dialog, setDialog] = useState<{
    phase: "pending" | "done" | "error";
    message: string;
  } | null>(null);
  const create = async () => {
    const progress = (message: string) =>
      setDialog({ phase: "pending", message });
    progress("Preparing the saved PDF…");
    try {
      const message = await controller.createVersion(
        resumeId,
        preview,
        progress,
      );
      setDialog({ phase: "done", message });
    } catch (error) {
      setDialog({ phase: "error", message: errorMessage(error) });
    }
  };
  const busy = dialog?.phase === "pending";
  const Icon = action.icon;
  return (
    <>
      <Button
        disabled={busy || action.disabled}
        aria-describedby={action.disabled && action.hint ? reasonId : undefined}
        onClick={() => guard(() => void create())}
      >
        <Icon data-icon="inline-start" />
        {action.label}
      </Button>
      <Dialog
        open={!!dialog}
        onOpenChange={(open) => {
          if (!open && !busy) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create version</DialogTitle>
            <DialogDescription
              role={dialog?.phase === "error" ? "alert" : "status"}
            >
              {dialog?.message}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setDialog(null)}
            >
              Close
            </Button>
            {dialog?.phase === "error" &&
              ![VERSION_BLOCKED, VERSION_CHANGED, VERSION_EMPTY].includes(
                dialog.message,
              ) && (
                <Button
                  onClick={() => {
                    setDialog(null);
                    guard(() => void create());
                  }}
                >
                  Retry
                </Button>
              )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

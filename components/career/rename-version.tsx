"use client";

import { type SyntheticEvent, useId, useState } from "react";

import { versionDate, versionTitle } from "@/components/career/resume-versions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { singleLine } from "@/lib/career/version-details";
import { errorMessage } from "@/lib/error-message";
import type { CareerController } from "@/stores/career/controller";
import {
  VERSION_DETAIL_LIMITS,
  type VersionListItem,
} from "@/types-and-constants/versions";

/** Edit one version's private title. Mount it with a new key each time it opens.
 * @param props Version owner, the listed version, visibility, and focus return.
 * @returns The rename dialog. A failed Save keeps the entered title.
 * @example <RenameVersion key={session} controller={controller} version={version} open onClose={close} finalFocus={focus} />
 */
export function RenameVersion({
  controller,
  version,
  open,
  onClose,
  finalFocus,
}: {
  controller: CareerController;
  version: VersionListItem;
  open: boolean;
  onClose: () => void;
  finalFocus: () => HTMLElement | null;
}) {
  const id = useId();
  const [opened] = useState(version.titleRevision);
  const [title, setTitle] = useState(() => versionTitle(version));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const entered = singleLine(title);
  const changedElsewhere =
    !busy && version.titleRevision !== opened && version.title !== entered;
  const close = () => {
    if (!busy) onClose();
  };
  const save = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (busy || !entered) return;
    if (entered === version.title) return onClose();
    setBusy(true);
    setError("");
    try {
      await controller.changeVersionDetails(version, {
        kind: "rename",
        title: entered,
        revision: version.titleRevision,
      });
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent finalFocus={finalFocus}>
        <form className="contents" onSubmit={(event) => void save(event)}>
          <DialogHeader>
            <DialogTitle>Rename version</DialogTitle>
            <DialogDescription>
              Captured{" "}
              <time dateTime={version.capturedAt}>
                {versionDate(version.capturedAt)}
              </time>
              . The capture and its PDF stay the same.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor={`${id}-title`}>Version title</FieldLabel>
            <Input
              id={`${id}-title`}
              value={title}
              readOnly={busy}
              required
              maxLength={VERSION_DETAIL_LIMITS.title}
              autoComplete="off"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(event) => setTitle(event.target.value)}
            />
            {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
          </Field>
          {changedElsewhere && (
            <p className="text-sm wrap-anywhere text-muted-foreground">
              The saved title is now “{version.title}”. Save replaces it.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !entered} aria-busy={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

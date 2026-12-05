"use client";

import { TriangleAlert } from "lucide-react";

import { DeleteWorkspaceData } from "@/components/career/delete-workspace-data";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type {
  CareerController,
  CareerState,
  WorkspaceDeletionResult,
} from "@/stores/career/controller";

/** The screen shown instead of the workspace when stored data is in an older,
 * unsupported format. Nothing is written to it. The owner can download the stored
 * data as JSON and delete it with the typed confirmation; storage rechecks the
 * reviewed identity before deleting and creating a fresh workspace.
 * @param props Owner kind, the blocked state, controller, and a deletion notice.
 * @returns The blocked workspace screen.
 * @example <BlockedWorkspace owner="guest" state={state} controller={controller} onDeleted={notify} />
 */
export function BlockedWorkspace({
  owner,
  state,
  controller,
  onDeleted,
}: {
  owner: "guest" | "account";
  state: CareerState & { blocked: NonNullable<CareerState["blocked"]> };
  controller: CareerController;
  onDeleted: (result: Extract<WorkspaceDeletionResult, { ok: true }>) => void;
}) {
  const { blocked } = state;
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(blocked.document ?? null, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `verso-unsupported-workspace-${blocked.workspaceId}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6">
      <h1 className="text-xl font-semibold">
        This workspace can&apos;t be opened
      </h1>
      <Alert>
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>Unsupported workspace format</AlertTitle>
        <AlertDescription>
          <p>{blocked.message}</p>
          <p>
            {owner === "account"
              ? "Your account workspace"
              : "The workspace in this browser"}{" "}
            is at revision {blocked.revision}. Verso doesn&apos;t convert older
            formats. To continue, delete this workspace&apos;s data and start
            fresh.
          </p>
        </AlertDescription>
      </Alert>
      <DeleteWorkspaceData
        owner={owner}
        head={{
          workspaceId: blocked.workspaceId,
          revision: blocked.revision,
          generation: blocked.generation,
        }}
        available
        busy={state.saving}
        unsaved={0}
        previousAvailable={false}
        deletion={state.workspaceDeletion}
        exportWorkspace={download}
        refreshRecovery={async () => {}}
        onDelete={(reviewed) => controller.deleteBlockedWorkspace(reviewed)}
        onResolve={(id) => controller.resolveWorkspaceDeletion(id)}
        onRetry={(id) => controller.retryWorkspaceDeletion(id)}
        onCancelAttempt={(id) => controller.cancelWorkspaceDeletion(id)}
        onDeleted={onDeleted}
      />
    </main>
  );
}

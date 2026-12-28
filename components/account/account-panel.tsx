"use client";

import { LoaderCircle, LogIn, LogOut, UserRoundPlus } from "lucide-react";

import { ConnectedAccounts } from "@/components/account/connected-accounts";
import { ConnectedApps } from "@/components/account/connected-apps";
import { DeleteAccount } from "@/components/account/delete-account";
import { ProviderIcon } from "@/components/account/provider-icon";
import { BrandLoading } from "@/components/brand/brand-loading";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { AccountActions } from "@/hooks/account/use-account-actions";
import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import { authPagePath } from "@/lib/account/return-path";
import type {
  AccountProviders,
  AccountSession,
  AccountSessionStore,
} from "@/stores/account/session";
import { openCareerStorage } from "@/stores/career/persistence";
import {
  ACCOUNT_PROVIDER_NAMES as PROVIDER_NAMES,
  ACCOUNT_PROVIDERS,
} from "@/types-and-constants/account";
import type { CareerDocument } from "@/types-and-constants/career";
import type { IncomingVersion } from "@/types-and-constants/versions";

/** Open the sign-in or sign-up page, returning to the current workspace URL.
 * @param mode Auth page to open.
 * @returns {void} Navigates away; drafts remain in this owner's recovery.
 * @example openAuthPage("sign-up")
 */
export function openAuthPage(mode: "sign-in" | "sign-up"): void {
  window.location.assign(
    authPagePath(mode, window.location.pathname + window.location.search),
  );
}

/** Settings › Account: sign-in entry points, identity, connected sign-in methods,
 * guarded sign-out, and account deletion.
 * @param props Session state and store, shared account actions, unconfirmed work count, workspace backup export, and optional guest-import content.
 * @returns Account panel content; never moves or merges workspaces by itself.
 * @example <AccountPanel session={session} store={store} actions={actions} unconfirmed={0} exportWorkspace={exportWorkspace} />
 */
export function AccountPanel({
  session,
  store,
  actions,
  unconfirmed,
  exportWorkspace,
  agents,
  children,
}: {
  session?: AccountSession;
  store?: AccountSessionStore;
  actions: AccountActions;
  unconfirmed: number;
  exportWorkspace: () => void;
  /** Connected AI apps of the signed-in owner. */
  agents?: AgentReviews | null;
  children?: React.ReactNode;
}) {
  if (!session || session.kind === "unavailable")
    return (
      <p>
        Accounts are not enabled on this deployment. Your workspace is saved in
        this browser.
      </p>
    );
  if (session.kind === "loading")
    return <BrandLoading variant="inline" message="Checking sign-in…" />;
  if (session.kind === "error") return <p role="alert">{session.message}</p>;

  const providerButtons = (
    <div className="flex flex-wrap gap-2">
      {ACCOUNT_PROVIDERS.filter((provider) => session.providers[provider]).map(
        (provider: keyof AccountProviders) => {
          const pending = actions.pendingProvider === provider;
          return (
            <Button
              key={provider}
              variant="outline"
              disabled={actions.busy}
              aria-busy={pending}
              onClick={() => void actions.signIn(provider)}
            >
              {pending ? (
                <LoaderCircle
                  data-icon="inline-start"
                  className="animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <ProviderIcon provider={provider} data-icon="inline-start" />
              )}
              {pending
                ? `Connecting to ${PROVIDER_NAMES[provider]}…`
                : `Sign in again with ${PROVIDER_NAMES[provider]}`}
            </Button>
          );
        },
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      {actions.error && (
        <Alert variant="destructive">
          <AlertTitle>Account action failed</AlertTitle>
          <AlertDescription>{actions.error}</AlertDescription>
        </Alert>
      )}
      {session.kind === "guest" ? (
        <>
          <p>
            You are using Verso as a guest. Your workspace is saved in this
            browser only. Sign in or create an account with Google or GitHub to
            save to an account you can open on other devices.
          </p>
          <p className="text-sm text-muted-foreground">
            Signing in does not move, merge, or replace the workspace saved in
            this browser; you can review and import it afterwards.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => openAuthPage("sign-in")}>
              <LogIn data-icon="inline-start" aria-hidden="true" />
              Sign in
            </Button>
            <Button variant="outline" onClick={() => openAuthPage("sign-up")}>
              <UserRoundPlus data-icon="inline-start" aria-hidden="true" />
              Create an account
            </Button>
          </div>
        </>
      ) : (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Signed in as</dt>
            <dd>{session.user.name}</dd>
            <dt className="text-muted-foreground">Email</dt>
            <dd>{session.user.email}</dd>
          </dl>
          <p>
            Saves go to your account and are confirmed only after the server
            acknowledges them. Drafts and unconfirmed Saves stay on this device
            until they are confirmed.
          </p>
          {session.kind === "expired" && (
            <Alert>
              <AlertTitle>Your sign-in expired</AlertTitle>
              <AlertDescription>
                Sign in again to finish saving. Your drafts and unconfirmed
                Saves are kept on this device.
              </AlertDescription>
            </Alert>
          )}
          {session.kind === "expired" && providerButtons}
          {session.kind === "authenticated" && store && (
            <ConnectedAccounts
              store={store}
              providers={session.providers}
              email={session.user.email}
            />
          )}
          {session.kind === "authenticated" && agents && (
            <ConnectedApps agents={agents} />
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              disabled={actions.busy}
              onClick={actions.requestSignOut}
            >
              <LogOut data-icon="inline-start" aria-hidden="true" />
              Sign out
            </Button>
          </div>
          {children}
          {session.kind === "authenticated" && store && (
            <>
              <Separator />
              <DeleteAccount
                store={store}
                user={session.user}
                providers={session.providers}
                unconfirmed={unconfirmed}
                exportWorkspace={exportWorkspace}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Confirm signing out while account work is unconfirmed.
 * @param props Shared account actions, unconfirmed count, and recovery export.
 * @returns The confirmation dialog; open only while `actions.confirming`.
 * @example <SignOutConfirmation actions={actions} unconfirmed={2} exportRecovery={exportRecovery} />
 */
export function SignOutConfirmation({
  actions,
  unconfirmed,
  exportRecovery,
}: {
  actions: AccountActions;
  unconfirmed: number;
  exportRecovery: () => void;
}) {
  return (
    <AlertDialog
      open={actions.confirming}
      onOpenChange={(open) => !open && actions.cancelSignOut()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out with unconfirmed work?</AlertDialogTitle>
          <AlertDialogDescription>
            {unconfirmed === 1 ? "1 change has" : `${unconfirmed} changes have`}{" "}
            not been confirmed by your account. They stay on this device and
            reappear when you sign in again as this user. Export recovery if you
            might sign in elsewhere.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-wrap">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="outline" onClick={exportRecovery}>
            Export recovery
          </Button>
          <AlertDialogAction
            variant="destructive"
            onClick={() => void actions.signOut()}
          >
            Sign out
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Read this browser's guest workspace with its active private versions, without changing them.
 * @returns The committed guest document and its versions as incoming versions, or undefined when no guest workspace is saved.
 * @example const guest = await readGuestPackage()
 */
export async function readGuestPackage(): Promise<
  { document: CareerDocument; versions: IncomingVersion[] } | undefined
> {
  const storage = await openCareerStorage();
  try {
    const { head, versions } = await storage.exportCollection();
    return {
      document: head.document,
      versions: versions.map(({ metadata, snapshot, pdf }) => {
        const { collectionId, ...entry } = metadata;
        void collectionId;
        return { metadata: entry, snapshot, pdf };
      }),
    };
  } catch (error) {
    if (String(error).includes("No saved workspace")) return undefined;
    throw error;
  } finally {
    storage.close();
  }
}

/** Offer the explicit, reviewed guest-workspace import.
 * @param props Review starter, disabled state, and review feedback.
 * @returns The separated guest-import section.
 * @example <GuestImport review={openReview} disabled={false} error="" />
 */
export function GuestImport({
  review,
  disabled,
  error,
}: {
  review: () => void;
  disabled: boolean;
  error: string;
}) {
  return (
    <>
      <Separator />
      <section
        aria-labelledby="guest-workspace-import-title"
        className="flex flex-col gap-2"
      >
        <div className="flex flex-col gap-1">
          <h3 id="guest-workspace-import-title" className="font-medium">
            Guest workspace import
          </h3>
          <p className="text-sm text-muted-foreground">
            Review the guest workspace saved in this browser. Importing copies
            it with its private versions into your account and keeps the
            outgoing copy as the previous workspace. The guest copy stays in
            this browser.
          </p>
        </div>
        <Button
          variant="outline"
          className="self-start"
          disabled={disabled}
          onClick={review}
        >
          Review guest workspace import
        </Button>
        {error && <p role="alert">{error}</p>}
      </section>
    </>
  );
}

import "server-only";

import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { jwt } from "better-auth/plugins";

import { getPrisma } from "@/lib/account/prisma";
import {
  AGENT_ACCESS_SECONDS,
  AGENT_SCOPES,
  REVIEW_CONNECTOR_PATH,
  REVIEW_CONSENT_PATH,
} from "@/types-and-constants/agent-review";

type Provider = "github" | "google";

/** Report which sign-in providers have complete server configuration.
 * Accounts stay disabled (guest-only app) unless the database, auth secret, base URL,
 * and at least one provider's credentials are present.
 * @returns Provider availability flags.
 * @example if (!accountProviders().github) return
 */
export function accountProviders(): Record<Provider, boolean> {
  const core = Boolean(
    process.env.DATABASE_URL &&
    process.env.BETTER_AUTH_SECRET &&
    process.env.BETTER_AUTH_URL,
  );
  return {
    github: Boolean(
      core && process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET,
    ),
    google: Boolean(
      core && process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
    ),
  };
}

/** Report whether any account sign-in is configured.
 * @returns {boolean} True when at least one provider is available.
 * @example if (!accountsEnabled()) return guestOnlyResponse()
 */
export function accountsEnabled(): boolean {
  const providers = accountProviders();
  return providers.github || providers.google;
}

/** Report whether AI apps can connect and receive reviews.
 * The scheduled cleanup must be configured too, because sent reviews expire.
 * @returns {boolean} True when accounts and cleanup are configured and the connector is switched on.
 * @example if (!reviewConnectorEnabled()) return notFound()
 */
export function reviewConnectorEnabled(): boolean {
  return (
    accountsEnabled() &&
    process.env.REVIEW_CONNECTOR === "1" &&
    Boolean(process.env.CRON_SECRET)
  );
}

/** Name the MCP endpoint that connector access tokens are issued for.
 * @returns {string} Absolute URL on the configured application origin.
 * @example reviewConnectorUrl() // "https://verso.example/api/mcp"
 */
export function reviewConnectorUrl(): string {
  return new URL(REVIEW_CONNECTOR_PATH, process.env.BETTER_AUTH_URL).href;
}

/** Configure agent authorization for the connector.
 * Stored resources and clients keep the scopes they were created with, so a new
 * scope also needs a migration like `20261231000001_career_shares`.
 * Agents identify themselves with a hosted metadata document (CIMD). Anonymous
 * registration stays off, and signed-in users cannot create OAuth clients.
 * @returns Better Auth plugins, or none while the connector is disabled.
 * @example betterAuth({ plugins: connectorPlugins() })
 */
function connectorPlugins(): BetterAuthOptions["plugins"] {
  if (!reviewConnectorEnabled()) return [];
  const scopes = [...Object.keys(AGENT_SCOPES), "offline_access"];
  return [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/sign-in",
      consentPage: REVIEW_CONSENT_PATH,
      resource: reviewConnectorUrl(),
      // Listed explicitly because an unset list is seeded as null, which
      // Prisma rejects for PostgreSQL arrays.
      resources: [{ identifier: reviewConnectorUrl(), allowedScopes: scopes }],
      scopes,
      clientPrivileges: () => false,
      accessTokenExpiresIn: AGENT_ACCESS_SECONDS,
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ];
}

/** Build the auth options from the environment without opening connections.
 * @returns {BetterAuthOptions} Database sessions, configured providers, and verified-email linking.
 * @example betterAuth(authOptions())
 */
export function authOptions(): BetterAuthOptions {
  const providers = accountProviders();
  return {
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    database: prismaAdapter(getPrisma(), { provider: "postgresql" }),
    socialProviders: {
      ...(providers.github
        ? {
            github: {
              clientId: process.env.GITHUB_CLIENT_ID!,
              clientSecret: process.env.GITHUB_CLIENT_SECRET!,
              // Sign-in never creates an account; the sign-up page requests it explicitly.
              disableImplicitSignUp: true,
            },
          }
        : {}),
      ...(providers.google
        ? {
            google: {
              clientId: process.env.GOOGLE_CLIENT_ID!,
              clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
              prompt: "select_account" as const,
              disableImplicitSignUp: true,
            },
          }
        : {}),
    },
    // Database sessions only: expiry and sign-out apply on the next request.
    session: { cookieCache: { enabled: false } },
    account: {
      accountLinking: {
        // Match only the providers' resolved, verified emails. Neither provider
        // may bypass verification, and the existing local email must be verified.
        enabled: true,
        disableImplicitLinking: false,
        requireLocalEmailVerified: true,
        trustedProviders: [],
        allowDifferentEmails: true,
        allowUnlinkingAll: false,
        updateUserInfoOnLink: false,
      },
    },
    // Sessions stay in cookies; only the connector token endpoint issues tokens.
    disabledPaths: ["/token"],
    plugins: connectorPlugins(),
    logger: { disabled: true },
  };
}

let instance: ReturnType<typeof betterAuth> | undefined;

/** Create the server-only auth service on first use.
 * @returns Shared database-backed auth service; throws when accounts are not configured.
 * @example const session = await getAuth().api.getSession({ headers: request.headers })
 */
export function getAuth(): ReturnType<typeof betterAuth> {
  if (instance) return instance;
  if (!accountsEnabled())
    throw new Error("Account sign-in is not configured on this deployment.");
  instance = betterAuth(authOptions());
  return instance;
}

/**
 * Webex bot authentication.
 *
 * Source: https://developer.webex.com/docs/authentication
 * (specs/001-webex-wxcc-messaging/contracts/webex-authentication.md, "Static bot token").
 *
 * The bot account authenticates every Webex Messaging API call with a static access token
 * supplied through environment configuration (`WEBEX_BOT_TOKEN`). The token is sent only as
 * the `Authorization: Bearer <token>` header and MUST never be logged (FR-012, FR-015).
 */

export interface WebexAuthHeaders {
  Authorization: string;
}

/** Builds the `Authorization: Bearer <token>` header for a Webex Messaging API request. */
export function buildWebexAuthHeaders(botToken: string): WebexAuthHeaders {
  if (!botToken || botToken.trim().length === 0) {
    throw new Error("Webex bot token is required to build authorization headers");
  }
  return { Authorization: `Bearer ${botToken}` };
}

/** Redaction-safe placeholder for structured logs; the raw token is never included. */
export function describeWebexAuthForLogs(): Record<string, string> {
  return { Authorization: "Bearer [REDACTED]" };
}

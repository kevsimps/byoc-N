/**
 * Root URL validation.
 *
 * Rule (see specs/001-webex-wxcc-messaging/research.md and deviations.md DEV-003):
 * root URL values MUST use HTTPS (or the secure websocket equivalent for bridge sockets),
 * MAY include a service subdomain (e.g. `https://api.example.com`), and MUST NOT contain a
 * path, query string, or fragment. Registrable-domain-only restriction was explicitly
 * rejected; any hostname is acceptable as long as the scheme and structural rules hold.
 */

export class RootUrlValidationError extends Error {
  readonly fieldName: string;

  constructor(fieldName: string, reason: string) {
    super(`${fieldName} is invalid: ${reason}`);
    this.name = "RootUrlValidationError";
    this.fieldName = fieldName;
  }
}

function assertNoPathQueryOrFragment(url: URL, fieldName: string): void {
  if (url.pathname !== "" && url.pathname !== "/") {
    throw new RootUrlValidationError(fieldName, "must not contain a path");
  }
  if (url.search !== "") {
    throw new RootUrlValidationError(fieldName, "must not contain a query string");
  }
  if (url.hash !== "") {
    throw new RootUrlValidationError(fieldName, "must not contain a fragment");
  }
  if (url.hostname.length === 0) {
    throw new RootUrlValidationError(fieldName, "must contain a hostname");
  }
}

/**
 * Validates an HTTPS root URL (e.g. `https://webexapis.com` or `https://api.example.com`).
 * Returns the normalized origin (no trailing slash).
 */
export function validateHttpsRoot(value: string, fieldName: string): string {
  if (!value || value.trim().length === 0) {
    throw new RootUrlValidationError(fieldName, "must not be empty");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new RootUrlValidationError(fieldName, "must be a well-formed URL");
  }

  if (url.protocol !== "https:") {
    throw new RootUrlValidationError(fieldName, "must use the https scheme");
  }

  assertNoPathQueryOrFragment(url, fieldName);
  return url.origin;
}

/**
 * Validates a secure websocket root URL (e.g. `wss://bridge.internal.example`).
 * Returns the normalized origin (no trailing slash).
 */
export function validateWssRoot(value: string, fieldName: string): string {
  if (!value || value.trim().length === 0) {
    throw new RootUrlValidationError(fieldName, "must not be empty");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new RootUrlValidationError(fieldName, "must be a well-formed URL");
  }

  if (url.protocol !== "wss:") {
    throw new RootUrlValidationError(fieldName, "must use the wss scheme");
  }

  assertNoPathQueryOrFragment(url, fieldName);
  return url.origin;
}

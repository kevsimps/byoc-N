/**
 * WxCC service-account authentication (refresh-token workflow).
 *
 * Endpoint: `POST https://webexapis.com/v1/access_token`
 * Source: https://developer.webex.com/docs/authentication
 * (specs/001-webex-wxcc-messaging/contracts/webex-authentication.md, "Refresh-token flow").
 *
 * Sends `application/x-www-form-urlencoded` fields `grant_type=refresh_token`, `client_id`,
 * `client_secret`, and `refresh_token`. Any replacement access/refresh token returned by the
 * platform is retained only in memory and is never logged (FR-012, FR-015).
 */

export class WxccAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WxccAuthError";
  }
}

export interface AcquireAccessTokenParams {
  /** Webex API root used for the shared OAuth token endpoint, e.g. `https://webexapis.com`. */
  webexApiRootUrl: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}

export interface WxccTokenState {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds; `0` when the response omitted `expires_in`. */
  expiresAt: number;
}

interface AccessTokenResponseBody {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
}

/** Performs one refresh-token exchange and returns the resulting token state. */
export async function acquireWxccAccessToken(
  params: AcquireAccessTokenParams,
): Promise<WxccTokenState> {
  const { webexApiRootUrl, clientId, clientSecret, refreshToken, fetchImpl = fetch } = params;

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });

  const response = await fetchImpl(`${webexApiRootUrl}/v1/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new WxccAuthError(`WxCC access token request failed with status ${response.status}`);
  }

  const data = (await response.json()) as AccessTokenResponseBody;
  if (!data.access_token || data.access_token.trim().length === 0) {
    throw new WxccAuthError("WxCC access token response is missing access_token");
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token && data.refresh_token.length > 0 ? data.refresh_token : refreshToken,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : 0,
  };
}

const EXPIRY_SAFETY_MARGIN_MS = 30_000;

/** Minimal capability needed by callers that only require a valid WxCC access token. */
export interface WxccAccessTokenProvider {
  getAccessToken(): Promise<string>;
}

/**
 * Holds the current WxCC token state in memory, refreshing on demand. The current refresh
 * token is always used (rotating to any replacement returned by the platform) so long-lived
 * processes keep working across multiple access-token expirations.
 */
export class WxccAuthManager implements WxccAccessTokenProvider {
  private tokenState: WxccTokenState | undefined;
  private readonly config: Omit<AcquireAccessTokenParams, "refreshToken">;
  private currentRefreshToken: string;

  constructor(config: Omit<AcquireAccessTokenParams, "refreshToken">, currentRefreshToken: string) {
    this.config = config;
    this.currentRefreshToken = currentRefreshToken;
  }

  private isCurrentTokenValid(): boolean {
    if (!this.tokenState) {
      return false;
    }
    if (this.tokenState.expiresAt === 0) {
      // Platform did not report an expiry; treat as valid until a caller forces a refresh.
      return true;
    }
    return this.tokenState.expiresAt - EXPIRY_SAFETY_MARGIN_MS > Date.now();
  }

  /** Returns a valid access token, refreshing through the OAuth flow only when required. */
  async getAccessToken(): Promise<string> {
    if (this.isCurrentTokenValid()) {
      return (this.tokenState as WxccTokenState).accessToken;
    }

    const nextState = await acquireWxccAccessToken({
      ...this.config,
      refreshToken: this.currentRefreshToken,
    });

    this.tokenState = nextState;
    this.currentRefreshToken = nextState.refreshToken;
    return nextState.accessToken;
  }

  /** Builds the `Authorization: Bearer <token>` header for a WxCC Tasks API request. */
  async getAuthHeaders(): Promise<{ Authorization: string }> {
    return { Authorization: `Bearer ${await this.getAccessToken()}` };
  }

  /** Forces the next `getAccessToken()` call to perform a fresh refresh-token exchange. */
  invalidate(): void {
    this.tokenState = undefined;
  }
}

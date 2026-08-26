# Contract: Webex Authentication

**Documentation source**: https://developer.webex.com/docs/authentication

## Static bot token

The bot uses an access token supplied through environment configuration. It is sent as a
Bearer authorization header and is never logged.

## Refresh-token flow

`POST https://webexapis.com/v1/access_token`

Send `application/x-www-form-urlencoded` fields:

```text
grant_type=refresh_token
client_id=<client id>
client_secret=<client secret>
refresh_token=<refresh token>
```

Store replacement access/refresh tokens securely when returned. Authentication errors are
logged only with redacted context.

## Post-Implementation Audit (2026-08-26)

Implemented in `src/integrations/webex/auth.ts` (static bot token header builder) and
`src/integrations/wxcc/auth.ts` (`acquireWxccAccessToken()` / `WxccAuthManager`), which POST
the exact documented form fields to `{webexApiRootUrl}/v1/access_token` and retain any
replacement access/refresh token only in memory. No discrepancies found.

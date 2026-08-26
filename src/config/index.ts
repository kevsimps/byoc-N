/**
 * Configuration loading and validation.
 *
 * Loads `.env` (if present) into `process.env` without overwriting values already set by the
 * host environment, then validates every required Webex, WxCC, bridge, and runtime variable
 * before the service processes any message (FR-013). Root URL values are validated using
 * `./root-url.ts`. Configuration errors NEVER include secret values, only variable names and
 * structural reasons, satisfying FR-015's redaction requirement.
 */

import { existsSync, readFileSync } from "node:fs";
import { validateHttpsRoot, validateWssRoot } from "./root-url.ts";

export interface WebexConfig {
  botToken: string;
  botEmail: string;
  apiRootUrl: string;
}

export interface WxccConfig {
  apiRootUrl: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  channel: string;
  businessAddress: string;
}

export interface BridgeConfig {
  httpBaseUrl: string;
  wsBaseUrl: string;
  pairId: string;
  webhookTimeoutMs: number;
  reconnectDelayMs: number;
}

export interface RuntimeConfig {
  logLevel: string;
}

export interface Config {
  webex: WebexConfig;
  wxcc: WxccConfig;
  bridge: BridgeConfig;
  runtime: RuntimeConfig;
}

export interface ConfigIssue {
  field: string;
  reason: string;
}

export class ConfigValidationError extends Error {
  readonly issues: ConfigIssue[];

  constructor(issues: ConfigIssue[]) {
    super(
      `Configuration validation failed for: ${issues
        .map((issue) => `${issue.field} (${issue.reason})`)
        .join(", ")}`,
    );
    this.name = "ConfigValidationError";
    this.issues = issues;
  }
}

const REQUIRED_STRING_VARS = [
  "WEBEX_BOT_TOKEN",
  "WEBEX_BOT_EMAIL",
  "WEBEX_API_ROOT_URL",
  "WXCC_API_ROOT_URL",
  "WXCC_CLIENT_ID",
  "WXCC_CLIENT_SECRET",
  "WXCC_REFRESH_TOKEN",
  "WXCC_CHANNEL",
  "WXCC_BUSINESS_ADDRESS",
  "BRIDGE_HTTP_BASE_URL",
  "BRIDGE_WS_BASE_URL",
  "BRIDGE_PAIR_ID",
] as const;

const PAIR_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Reads a `.env` file (dotenv-compatible KEY=VALUE lines, `#` comments, optional quotes) and
 * merges values into `process.env` without overwriting variables already defined by the host
 * environment. No dependency on a third-party dotenv package is required for this lab.
 */
export function loadEnvFile(path = ".env"): void {
  if (!existsSync(path)) {
    return;
  }

  const content = readFileSync(path, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key.length > 0 && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function parsePositiveInt(
  env: NodeJS.ProcessEnv,
  field: string,
  fallback: number,
  issues: ConfigIssue[],
): number {
  const raw = env[field];
  if (raw === undefined || raw.trim().length === 0) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    issues.push({ field, reason: "must be a positive integer" });
    return fallback;
  }
  return parsed;
}

/**
 * Validates and builds the immutable application configuration from the supplied environment
 * (defaults to `process.env`). Throws {@link ConfigValidationError} listing every missing or
 * invalid field (by name only) when validation fails.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const issues: ConfigIssue[] = [];

  for (const field of REQUIRED_STRING_VARS) {
    const value = env[field];
    if (value === undefined || value.trim().length === 0) {
      issues.push({ field, reason: "is required and must not be empty" });
    }
  }

  // Fail fast on missing required values before attempting structural (e.g. URL) validation,
  // since an empty string cannot be parsed as a URL and would otherwise produce a redundant issue.
  if (issues.length > 0) {
    throw new ConfigValidationError(issues);
  }

  let webexApiRootUrl = "";
  let wxccApiRootUrl = "";
  let bridgeHttpBaseUrl = "";
  let bridgeWsBaseUrl = "";

  try {
    webexApiRootUrl = validateHttpsRoot(env.WEBEX_API_ROOT_URL as string, "WEBEX_API_ROOT_URL");
  } catch (error) {
    issues.push({ field: "WEBEX_API_ROOT_URL", reason: (error as Error).message });
  }

  try {
    wxccApiRootUrl = validateHttpsRoot(env.WXCC_API_ROOT_URL as string, "WXCC_API_ROOT_URL");
  } catch (error) {
    issues.push({ field: "WXCC_API_ROOT_URL", reason: (error as Error).message });
  }

  try {
    bridgeHttpBaseUrl = validateHttpsRoot(
      env.BRIDGE_HTTP_BASE_URL as string,
      "BRIDGE_HTTP_BASE_URL",
    );
  } catch (error) {
    issues.push({ field: "BRIDGE_HTTP_BASE_URL", reason: (error as Error).message });
  }

  try {
    bridgeWsBaseUrl = validateWssRoot(env.BRIDGE_WS_BASE_URL as string, "BRIDGE_WS_BASE_URL");
  } catch (error) {
    issues.push({ field: "BRIDGE_WS_BASE_URL", reason: (error as Error).message });
  }

  const pairId = env.BRIDGE_PAIR_ID as string;
  if (!PAIR_ID_PATTERN.test(pairId)) {
    issues.push({
      field: "BRIDGE_PAIR_ID",
      reason: "must match [a-zA-Z0-9_-]{1,64}",
    });
  }

  const webhookTimeoutMs = parsePositiveInt(env, "BRIDGE_WEBHOOK_TIMEOUT_MS", 10_000, issues);
  const reconnectDelayMs = parsePositiveInt(env, "BRIDGE_RECONNECT_DELAY_MS", 1_000, issues);

  if (issues.length > 0) {
    throw new ConfigValidationError(issues);
  }

  return {
    webex: {
      botToken: env.WEBEX_BOT_TOKEN as string,
      botEmail: env.WEBEX_BOT_EMAIL as string,
      apiRootUrl: webexApiRootUrl,
    },
    wxcc: {
      apiRootUrl: wxccApiRootUrl,
      clientId: env.WXCC_CLIENT_ID as string,
      clientSecret: env.WXCC_CLIENT_SECRET as string,
      refreshToken: env.WXCC_REFRESH_TOKEN as string,
      channel: env.WXCC_CHANNEL as string,
      businessAddress: env.WXCC_BUSINESS_ADDRESS as string,
    },
    bridge: {
      httpBaseUrl: bridgeHttpBaseUrl,
      wsBaseUrl: bridgeWsBaseUrl,
      pairId,
      webhookTimeoutMs,
      reconnectDelayMs,
    },
    runtime: {
      logLevel: env.LOG_LEVEL && env.LOG_LEVEL.trim().length > 0 ? env.LOG_LEVEL : "info",
    },
  };
}

/** Canonical list of every required template variable, grouped by service. Used by config-template tests. */
export const REQUIRED_ENV_VARS_BY_SERVICE = {
  webex: ["WEBEX_BOT_TOKEN", "WEBEX_BOT_EMAIL", "WEBEX_API_ROOT_URL"],
  wxcc: [
    "WXCC_API_ROOT_URL",
    "WXCC_CLIENT_ID",
    "WXCC_CLIENT_SECRET",
    "WXCC_REFRESH_TOKEN",
    "WXCC_CHANNEL",
    "WXCC_BUSINESS_ADDRESS",
  ],
  bridge: [
    "BRIDGE_HTTP_BASE_URL",
    "BRIDGE_WS_BASE_URL",
    "BRIDGE_PAIR_ID",
    "BRIDGE_WEBHOOK_TIMEOUT_MS",
    "BRIDGE_RECONNECT_DELAY_MS",
  ],
  runtime: ["LOG_LEVEL"],
} as const;

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, ConfigValidationError } from "../../src/config/index.ts";
import { validateHttpsRoot, validateWssRoot, RootUrlValidationError } from "../../src/config/root-url.ts";

function validEnv(overrides: Partial<NodeJS.ProcessEnv> = {}): NodeJS.ProcessEnv {
  return {
    WEBEX_BOT_TOKEN: "bot-secret-token-value",
    WEBEX_BOT_EMAIL: "bot@example.com",
    WEBEX_API_ROOT_URL: "https://webexapis.com",
    WXCC_API_ROOT_URL: "https://api.wxcc-us1.example.com",
    WXCC_CLIENT_ID: "client-id-123",
    WXCC_CLIENT_SECRET: "client-secret-value",
    WXCC_REFRESH_TOKEN: "refresh-token-value",
    WXCC_CHANNEL: "my-custom-channel",
    WXCC_BUSINESS_ADDRESS: "support@channel.biz",
    BRIDGE_HTTP_BASE_URL: "https://bridge.internal.example",
    BRIDGE_WS_BASE_URL: "wss://bridge.internal.example",
    BRIDGE_PAIR_ID: "lab_pair_01",
    BRIDGE_WEBHOOK_TIMEOUT_MS: "10000",
    BRIDGE_RECONNECT_DELAY_MS: "1000",
    LOG_LEVEL: "info",
    ...overrides,
  } as NodeJS.ProcessEnv;
}

describe("config/index loadConfig", () => {
  test("builds a typed config from a fully valid environment", () => {
    const config = loadConfig(validEnv());
    assert.equal(config.webex.botToken, "bot-secret-token-value");
    assert.equal(config.webex.apiRootUrl, "https://webexapis.com");
    assert.equal(config.wxcc.apiRootUrl, "https://api.wxcc-us1.example.com");
    assert.equal(config.wxcc.channel, "my-custom-channel");
    assert.equal(config.bridge.pairId, "lab_pair_01");
    assert.equal(config.bridge.webhookTimeoutMs, 10000);
    assert.equal(config.bridge.reconnectDelayMs, 1000);
    assert.equal(config.runtime.logLevel, "info");
  });

  test("defaults optional numeric and runtime fields when omitted", () => {
    const env = validEnv();
    delete (env as Record<string, string | undefined>).BRIDGE_WEBHOOK_TIMEOUT_MS;
    delete (env as Record<string, string | undefined>).BRIDGE_RECONNECT_DELAY_MS;
    delete (env as Record<string, string | undefined>).LOG_LEVEL;
    const config = loadConfig(env);
    assert.equal(config.bridge.webhookTimeoutMs, 10000);
    assert.equal(config.bridge.reconnectDelayMs, 1000);
    assert.equal(config.runtime.logLevel, "info");
  });

  test("throws ConfigValidationError listing every missing required field", () => {
    const env = validEnv();
    delete (env as Record<string, string | undefined>).WEBEX_BOT_TOKEN;
    delete (env as Record<string, string | undefined>).WXCC_CLIENT_SECRET;

    assert.throws(
      () => loadConfig(env),
      (error: unknown) => {
        assert.ok(error instanceof ConfigValidationError);
        const fields = error.issues.map((issue) => issue.field);
        assert.ok(fields.includes("WEBEX_BOT_TOKEN"));
        assert.ok(fields.includes("WXCC_CLIENT_SECRET"));
        return true;
      },
    );
  });

  test("configuration errors never include secret values, only field names and reasons", () => {
    const env = validEnv({ WXCC_CLIENT_SECRET: "" } as Partial<NodeJS.ProcessEnv>);
    try {
      loadConfig(env);
      assert.fail("expected ConfigValidationError");
    } catch (error) {
      assert.ok(error instanceof ConfigValidationError);
      assert.ok(!error.message.includes("bot-secret-token-value"));
      assert.ok(!error.message.includes("refresh-token-value"));
      assert.ok(error.message.includes("WXCC_CLIENT_SECRET"));
    }
  });

  test("rejects a bridge pair ID that does not match the required pattern", () => {
    const env = validEnv({ BRIDGE_PAIR_ID: "invalid pair id!" });
    assert.throws(() => loadConfig(env), ConfigValidationError);
  });

  test("rejects a non-positive bridge timeout", () => {
    const env = validEnv({ BRIDGE_WEBHOOK_TIMEOUT_MS: "-5" });
    assert.throws(() => loadConfig(env), ConfigValidationError);
  });
});

describe("config/root-url validateHttpsRoot", () => {
  test("accepts a bare HTTPS domain", () => {
    assert.equal(validateHttpsRoot("https://example.com", "TEST"), "https://example.com");
  });

  test("accepts an HTTPS service subdomain", () => {
    assert.equal(
      validateHttpsRoot("https://api.example.com", "TEST"),
      "https://api.example.com",
    );
  });

  test("rejects a URL containing a path", () => {
    assert.throws(() => validateHttpsRoot("https://example.com/v1", "TEST"), RootUrlValidationError);
  });

  test("rejects a URL containing a query string", () => {
    assert.throws(() => validateHttpsRoot("https://example.com?x=1", "TEST"), RootUrlValidationError);
  });

  test("rejects a URL containing a fragment", () => {
    assert.throws(() => validateHttpsRoot("https://example.com#frag", "TEST"), RootUrlValidationError);
  });

  test("rejects a non-HTTPS scheme", () => {
    assert.throws(() => validateHttpsRoot("http://example.com", "TEST"), RootUrlValidationError);
  });

  test("rejects an empty value", () => {
    assert.throws(() => validateHttpsRoot("", "TEST"), RootUrlValidationError);
  });
});

describe("config/root-url validateWssRoot", () => {
  test("accepts a bare wss domain", () => {
    assert.equal(validateWssRoot("wss://bridge.example.com", "TEST"), "wss://bridge.example.com");
  });

  test("rejects an http scheme for a websocket root", () => {
    assert.throws(() => validateWssRoot("https://bridge.example.com", "TEST"), RootUrlValidationError);
  });

  test("rejects a websocket root containing a path", () => {
    assert.throws(() => validateWssRoot("wss://bridge.example.com/socket", "TEST"), RootUrlValidationError);
  });
});

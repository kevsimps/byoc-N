import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { getMessage, classifyMessageContent, WebexMessageError } from "../../src/integrations/webex/messages.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "fixtures", "webex-messaging");

/**
 * Contract tests for `GET https://webexapis.com/v1/messages/{messageId}`.
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 * specs/001-webex-wxcc-messaging/contracts/webex-messaging.md
 */
describe("contract: GET /v1/messages/{messageId}", () => {
  test("retrieves a valid text message and requests the exact official endpoint", async () => {
    const fixture = loadJsonFile(path.join(fixturesDir, "get-message-valid-text.json"));
    let requestedUrl: string | undefined;
    let requestedAuth: string | undefined;

    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      requestedUrl = url.toString();
      requestedAuth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      return new Response(JSON.stringify(fixture), { status: 200 });
    }) as typeof fetch;

    const message = await getMessage({
      apiRootUrl: "https://webexapis.com",
      botToken: "bot-token-value",
      messageId: "msg-123",
      fetchImpl: fakeFetch,
    });

    assert.equal(requestedUrl, "https://webexapis.com/v1/messages/msg-123");
    assert.equal(requestedAuth, "Bearer bot-token-value");
    assert.equal(message.personEmail, "customer@example.com");
    assert.equal(classifyMessageContent(message), "text");
  });

  test("classifies an empty text field for rejection", async () => {
    const fixture = loadJsonFile(path.join(fixturesDir, "get-message-empty-text.json"));
    const fakeFetch = (async () => new Response(JSON.stringify(fixture), { status: 200 })) as typeof fetch;

    const message = await getMessage({
      apiRootUrl: "https://webexapis.com",
      botToken: "bot-token-value",
      messageId: "msg-124",
      fetchImpl: fakeFetch,
    });

    assert.equal(classifyMessageContent(message), "empty");
  });

  test("classifies a message with no text field (attachment-only) as non-text for rejection", async () => {
    const fixture = loadJsonFile(path.join(fixturesDir, "get-message-non-text-attachment.json"));
    const fakeFetch = (async () => new Response(JSON.stringify(fixture), { status: 200 })) as typeof fetch;

    const message = await getMessage({
      apiRootUrl: "https://webexapis.com",
      botToken: "bot-token-value",
      messageId: "msg-125",
      fetchImpl: fakeFetch,
    });

    assert.equal(classifyMessageContent(message), "non-text");
  });

  test("throws WebexMessageError on a non-2xx response instead of returning invalid data", async () => {
    const fakeFetch = (async () => new Response("not found", { status: 404 })) as typeof fetch;

    await assert.rejects(
      () =>
        getMessage({
          apiRootUrl: "https://webexapis.com",
          botToken: "bot-token-value",
          messageId: "missing",
          fetchImpl: fakeFetch,
        }),
      WebexMessageError,
    );
  });

  test("throws WebexMessageError when the response fails official schema validation", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ id: "only-id" }), { status: 200 })) as typeof fetch;

    await assert.rejects(
      () =>
        getMessage({
          apiRootUrl: "https://webexapis.com",
          botToken: "bot-token-value",
          messageId: "malformed",
          fetchImpl: fakeFetch,
        }),
      WebexMessageError,
    );
  });
});

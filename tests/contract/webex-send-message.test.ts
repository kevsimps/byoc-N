import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { sendMessage, END_OF_CHAT_NOTICE, WebexMessageError } from "../../src/integrations/webex/messages.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "fixtures", "webex-send-message");

/**
 * Contract tests for `POST https://webexapis.com/v1/messages`, used exclusively to deliver the
 * fixed end-of-chat notice.
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 * specs/001-webex-wxcc-messaging/contracts/webex-messaging.md
 */
describe("contract: POST /v1/messages (end-of-chat notice)", () => {
  test("sends only roomId and text using the exact fixed notice string and returns the validated response", async () => {
    const responseFixture = loadJsonFile(path.join(fixturesDir, "send-message-response.json"));
    let requestedUrl: string | undefined;
    let requestedBody: unknown;
    let requestedAuth: string | undefined;

    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      requestedUrl = url.toString();
      requestedBody = JSON.parse(init?.body as string);
      requestedAuth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      return new Response(JSON.stringify(responseFixture), { status: 200 });
    }) as typeof fetch;

    const response = await sendMessage({
      apiRootUrl: "https://webexapis.com",
      botToken: "bot-token-value",
      roomId: "room-1",
      text: END_OF_CHAT_NOTICE,
      fetchImpl: fakeFetch,
    });

    assert.equal(requestedUrl, "https://webexapis.com/v1/messages");
    assert.equal(requestedAuth, "Bearer bot-token-value");
    assert.deepEqual(requestedBody, {
      roomId: "room-1",
      text: "This chat has ended. Send another message to start a new chat.",
    });
    assert.equal(response.roomId, "Y2lzY29zcGFyazovL3VzL1JPT00vYmJjZWIxYWQtNDNmMS0zYjU4LTkxNDctZjE0YmIwYzRkMTU0");
    assert.equal(response.text, "This chat has ended. Send another message to start a new chat.");
  });

  test("throws WebexMessageError on a non-2xx response", async () => {
    const fakeFetch = (async () => new Response("server error", { status: 500 })) as typeof fetch;

    await assert.rejects(
      () =>
        sendMessage({
          apiRootUrl: "https://webexapis.com",
          botToken: "bot-token-value",
          roomId: "room-1",
          text: END_OF_CHAT_NOTICE,
          fetchImpl: fakeFetch,
        }),
      WebexMessageError,
    );
  });

  test("throws WebexMessageError when the response body fails Message response schema validation (FR-019)", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ roomId: "room-1" }), { status: 200 })) as typeof fetch;

    await assert.rejects(
      () =>
        sendMessage({
          apiRootUrl: "https://webexapis.com",
          botToken: "bot-token-value",
          roomId: "room-1",
          text: END_OF_CHAT_NOTICE,
          fetchImpl: fakeFetch,
        }),
      WebexMessageError,
    );
  });
});

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { appendTaskMessage, WxccTaskError } from "../../src/integrations/wxcc/tasks.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "fixtures", "wxcc-task-message");

/**
 * Contract tests for `POST {wxcc-root}/v2/tasks/{taskId}/messages` using the official
 * `TaskMessageRequest` schema.
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
 * specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 */
describe("contract: POST /v2/tasks/{taskId}/messages", () => {
  test("sends only official TaskMessageRequest fields and returns the append correlation ID", async () => {
    const responseFixture = loadJsonFile(path.join(fixturesDir, "task-message-response.json"));
    let requestedUrl: string | undefined;
    let requestedBody: unknown;
    let requestedAuth: string | undefined;

    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      requestedUrl = url.toString();
      requestedBody = JSON.parse(init?.body as string);
      requestedAuth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      return new Response(JSON.stringify(responseFixture), { status: 202 });
    }) as typeof fetch;

    const appendId = await appendTaskMessage({
      apiRootUrl: "https://api.wxcc-us1.example.com",
      accessToken: "wxcc-access-token",
      taskId: "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7",
      messageId: "5c1a2f10-8f2f-4e2a-9d29-7a3c7d1a1234",
      messageText: "I have more details to share.",
      messageTimestampMs: 1779785600000,
      fetchImpl: fakeFetch,
    });

    assert.equal(
      requestedUrl,
      "https://api.wxcc-us1.example.com/v2/tasks/044ea619-a0ad-41a3-9ed9-c2563a9bd6b7/messages",
    );
    assert.equal(requestedAuth, "Bearer wxcc-access-token");
    assert.deepEqual(requestedBody, {
      mediaType: "customMessaging",
      channelParams: {
        type: "text",
        message: {
          aliasId: "5c1a2f10-8f2f-4e2a-9d29-7a3c7d1a1234",
          text: "I have more details to share.",
          timestamp: 1779785600000,
        },
      },
    });
    assert.equal(appendId, "5c1a2f10-8f2f-4e2a-9d29-7a3c7d1a1234");
  });

  test("throws WxccTaskError when the response status is not 202", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ message: "not found" }), { status: 404 })) as typeof fetch;

    await assert.rejects(
      () =>
        appendTaskMessage({
          apiRootUrl: "https://api.wxcc-us1.example.com",
          accessToken: "wxcc-access-token",
          taskId: "missing-task",
          messageId: "msg-1",
          messageText: "hello",
          messageTimestampMs: 0,
          fetchImpl: fakeFetch,
        }),
      WxccTaskError,
    );
  });

  test("throws WxccTaskError when the 202 response body fails schema validation", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ meta: {} }), { status: 202 })) as typeof fetch;

    await assert.rejects(
      () =>
        appendTaskMessage({
          apiRootUrl: "https://api.wxcc-us1.example.com",
          accessToken: "wxcc-access-token",
          taskId: "task-1",
          messageId: "msg-1",
          messageText: "hello",
          messageTimestampMs: 0,
          fetchImpl: fakeFetch,
        }),
      WxccTaskError,
    );
  });
});

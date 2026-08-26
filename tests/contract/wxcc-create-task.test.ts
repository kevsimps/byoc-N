import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { createTask, WxccTaskError } from "../../src/integrations/wxcc/tasks.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "fixtures", "wxcc-create-task");

/**
 * Contract tests for `POST {wxcc-root}/v2/tasks` using the official `CreateTaskRequestV2` schema.
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
 * specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 */
describe("contract: POST /v2/tasks", () => {
  test("sends only official CreateTaskRequestV2 fields and returns the created task ID", async () => {
    const responseFixture = loadJsonFile(path.join(fixturesDir, "create-task-response.json"));
    let requestedUrl: string | undefined;
    let requestedBody: unknown;
    let requestedAuth: string | undefined;

    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      requestedUrl = url.toString();
      requestedBody = JSON.parse(init?.body as string);
      requestedAuth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      return new Response(JSON.stringify(responseFixture), { status: 201 });
    }) as typeof fetch;

    const taskId = await createTask({
      apiRootUrl: "https://api.wxcc-us1.example.com",
      accessToken: "wxcc-access-token",
      channel: "my-custom-channel",
      businessAddress: "support@channel.biz",
      originId: "customer@example.com",
      originName: "Customer Name",
      messageId: "90a896bc-5eb5-4d15-8e11-f62e99751c21",
      messageText: "Hello, I need help with my order.",
      messageTimestampMs: 1779785508649,
      fetchImpl: fakeFetch,
    });

    assert.equal(requestedUrl, "https://api.wxcc-us1.example.com/v2/tasks");
    assert.equal(requestedAuth, "Bearer wxcc-access-token");
    assert.deepEqual(requestedBody, {
      origin: { id: "customer@example.com", name: "Customer Name" },
      destination: { id: "support@channel.biz", type: "businessAddress" },
      channelType: "customMessaging",
      channel: "my-custom-channel",
      channelParams: {
        type: "text",
        message: {
          aliasId: "90a896bc-5eb5-4d15-8e11-f62e99751c21",
          text: "Hello, I need help with my order.",
          timestamp: 1779785508649,
        },
      },
    });
    assert.equal(taskId, "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");
  });

  test("throws WxccTaskError when the response status is not 201", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ message: "bad request" }), { status: 400 })) as typeof fetch;

    await assert.rejects(
      () =>
        createTask({
          apiRootUrl: "https://api.wxcc-us1.example.com",
          accessToken: "wxcc-access-token",
          channel: "my-custom-channel",
          businessAddress: "support@channel.biz",
          originId: "customer@example.com",
          originName: "Customer Name",
          messageId: "msg-1",
          messageText: "hello",
          messageTimestampMs: 0,
          fetchImpl: fakeFetch,
        }),
      WxccTaskError,
    );
  });

  test("accepts the asynchronous 202 response returned by the lab WxCC service", async () => {
    const responseFixture = loadJsonFile(path.join(fixturesDir, "create-task-response.json"));
    const fakeFetch = (async () =>
      new Response(JSON.stringify(responseFixture), { status: 202 })) as typeof fetch;

    const taskId = await createTask({
      apiRootUrl: "https://api.wxcc-us1.example.com",
      accessToken: "wxcc-access-token",
      channel: "my-custom-channel",
      businessAddress: "support@channel.biz",
      originId: "customer@example.com",
      originName: "Customer Name",
      messageId: "msg-202",
      messageText: "hello",
      messageTimestampMs: 0,
      fetchImpl: fakeFetch,
    });

    assert.equal(taskId, "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");
  });

  test("throws WxccTaskError when the 201 response body fails schema validation", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ meta: {} }), { status: 201 })) as typeof fetch;

    await assert.rejects(
      () =>
        createTask({
          apiRootUrl: "https://api.wxcc-us1.example.com",
          accessToken: "wxcc-access-token",
          channel: "my-custom-channel",
          businessAddress: "support@channel.biz",
          originId: "customer@example.com",
          originName: "Customer Name",
          messageId: "msg-1",
          messageText: "hello",
          messageTimestampMs: 0,
          fetchImpl: fakeFetch,
        }),
      WxccTaskError,
    );
  });
});

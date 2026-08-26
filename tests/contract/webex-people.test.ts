import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { lookupPersonByEmail, WebexPersonError } from "../../src/integrations/webex/people.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "fixtures", "webex-people");

/**
 * Contract tests for `GET https://webexapis.com/v1/people?email={email}`.
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 * specs/001-webex-wxcc-messaging/contracts/webex-people.md
 */
describe("contract: GET /v1/people?email=", () => {
  test("resolves personEmail and displayName from the official PersonCollectionResponse", async () => {
    const fixture = loadJsonFile(path.join(fixturesDir, "person-collection-response.json"));
    let requestedUrl: string | undefined;

    const fakeFetch = (async (url: string | URL) => {
      requestedUrl = url.toString();
      return new Response(JSON.stringify(fixture), { status: 200 });
    }) as typeof fetch;

    const identity = await lookupPersonByEmail({
      apiRootUrl: "https://webexapis.com",
      botToken: "bot-token-value",
      email: "customer@example.com",
      fetchImpl: fakeFetch,
    });

    assert.equal(requestedUrl, "https://webexapis.com/v1/people?email=customer%40example.com");
    assert.equal(identity.personEmail, "customer@example.com");
    assert.equal(identity.displayName, "Customer Name");
  });

  test("throws WebexPersonError when no person is found for the email", async () => {
    const fixture = loadJsonFile(path.join(fixturesDir, "person-collection-empty.json"));
    const fakeFetch = (async () => new Response(JSON.stringify(fixture), { status: 200 })) as typeof fetch;

    await assert.rejects(
      () =>
        lookupPersonByEmail({
          apiRootUrl: "https://webexapis.com",
          botToken: "bot-token-value",
          email: "unknown@example.com",
          fetchImpl: fakeFetch,
        }),
      WebexPersonError,
    );
  });

  test("throws WebexPersonError on a non-2xx response", async () => {
    const fakeFetch = (async () => new Response("forbidden", { status: 403 })) as typeof fetch;

    await assert.rejects(
      () =>
        lookupPersonByEmail({
          apiRootUrl: "https://webexapis.com",
          botToken: "bot-token-value",
          email: "customer@example.com",
          fetchImpl: fakeFetch,
        }),
      WebexPersonError,
    );
  });
});

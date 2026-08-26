import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { REQUIRED_ENV_VARS_BY_SERVICE } from "../../src/config/index.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const envExamplePath = path.join(here, "..", "..", ".env.example");

function parseEnvExample(): { keys: string[]; sectionOf: Record<string, string> } {
  const content = readFileSync(envExamplePath, "utf8");
  const lines = content.split(/\r?\n/);
  const keys: string[] = [];
  const sectionOf: Record<string, string> = {};
  let currentSection = "";

  for (const line of lines) {
    const sectionHeader = line.match(/^# --- (.+) ---$/);
    if (sectionHeader) {
      currentSection = sectionHeader[1] as string;
      continue;
    }
    const assignment = line.match(/^([A-Z0-9_]+)=/);
    if (assignment) {
      const key = assignment[1] as string;
      keys.push(key);
      sectionOf[key] = currentSection;
    }
  }

  return { keys, sectionOf };
}

describe("unit: .env.example configuration template", () => {
  test("declares every required variable exactly once", () => {
    const { keys } = parseEnvExample();
    const allRequired = Object.values(REQUIRED_ENV_VARS_BY_SERVICE).flat();

    for (const requiredKey of allRequired) {
      const occurrences = keys.filter((key) => key === requiredKey).length;
      assert.equal(occurrences, 1, `${requiredKey} must appear exactly once in .env.example`);
    }
  });

  test("declares no undocumented/extra keys beyond the canonical required set", () => {
    const { keys } = parseEnvExample();
    const allRequired = new Set<string>(Object.values(REQUIRED_ENV_VARS_BY_SERVICE).flat());

    for (const key of keys) {
      assert.ok(allRequired.has(key), `${key} in .env.example is not a documented required variable`);
    }
  });

  test("groups every variable under its correct service section", () => {
    const { sectionOf } = parseEnvExample();

    for (const key of REQUIRED_ENV_VARS_BY_SERVICE.webex) {
      assert.match(sectionOf[key] as string, /Webex Messaging/i);
    }
    for (const key of REQUIRED_ENV_VARS_BY_SERVICE.wxcc) {
      assert.match(sectionOf[key] as string, /Webex Contact Center|WxCC/i);
    }
    for (const key of REQUIRED_ENV_VARS_BY_SERVICE.bridge) {
      assert.match(sectionOf[key] as string, /bridge/i);
    }
    for (const key of REQUIRED_ENV_VARS_BY_SERVICE.runtime) {
      assert.match(sectionOf[key] as string, /Runtime/i);
    }
  });

  test("contains no populated secret-like values (template only, never committed secrets)", () => {
    const content = readFileSync(envExamplePath, "utf8");
    const secretKeys = [
      "WEBEX_BOT_TOKEN",
      "WXCC_CLIENT_SECRET",
      "WXCC_REFRESH_TOKEN",
      "WXCC_CLIENT_ID",
    ];
    for (const key of secretKeys) {
      const match = content.match(new RegExp(`^${key}=(.*)$`, "m"));
      assert.ok(match, `${key} must be present in .env.example`);
      assert.equal(match?.[1]?.trim(), "", `${key} must not carry a populated value in the template`);
    }
  });

  test("root URL template values (where populated) contain no path, query, or fragment", () => {
    const content = readFileSync(envExamplePath, "utf8");
    const rootUrlKeys = ["WEBEX_API_ROOT_URL", "WXCC_API_ROOT_URL", "BRIDGE_HTTP_BASE_URL", "BRIDGE_WS_BASE_URL"];
    for (const key of rootUrlKeys) {
      const match = content.match(new RegExp(`^${key}=(.*)$`, "m"));
      assert.ok(match);
      const value = match?.[1]?.trim() ?? "";
      if (value.length > 0) {
        assert.doesNotMatch(value, /[?#]/, `${key} template value must not contain a query or fragment`);
        assert.ok(
          value.startsWith("https://") || value.startsWith("wss://"),
          `${key} template value must use https:// or wss://`,
        );
      }
    }
  });
});

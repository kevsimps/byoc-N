/**
 * Webex People API integration.
 *
 * Official OpenAPI source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 * Documentation: https://developer.webex.com/docs/api/v1/people
 * Contract record: specs/001-webex-wxcc-messaging/contracts/webex-people.md
 *
 * Resolves the Webex sender to a person record and extracts its email and `displayName` for
 * the approved application mapping `origin.id = personEmail`, `origin.name = displayName`
 * (deviations.md DEV-002). Only the official `PersonCollectionResponse`/`Person` fields are
 * consumed; no local person DTO is sent externally (FR-021).
 */

import { buildWebexAuthHeaders } from "./auth.ts";
import {
  WEBEX_PERSON_COLLECTION_SCHEMA,
  WEBEX_PERSON_SCHEMA,
  validateAgainstSchema,
} from "../../contracts/validator.ts";

export class WebexPersonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebexPersonError";
  }
}

export interface LookupPersonParams {
  apiRootUrl: string;
  botToken: string;
  email: string;
  fetchImpl?: typeof fetch;
}

export interface ResolvedSenderIdentity {
  personEmail: string;
  displayName: string;
}

interface PersonRecord {
  emails?: unknown;
  displayName?: unknown;
}

/**
 * `GET {apiRootUrl}/v1/people?email={email}`
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 */
export async function lookupPersonByEmail(
  params: LookupPersonParams,
): Promise<ResolvedSenderIdentity> {
  const { apiRootUrl, botToken, email, fetchImpl = fetch } = params;
  const url = `${apiRootUrl}/v1/people?email=${encodeURIComponent(email)}`;

  const response = await fetchImpl(url, {
    method: "GET",
    headers: { ...buildWebexAuthHeaders(botToken) },
  });

  if (!response.ok) {
    throw new WebexPersonError(`Webex GET /v1/people failed with status ${response.status}`);
  }

  const body: unknown = await response.json();
  const result = validateAgainstSchema(body, WEBEX_PERSON_COLLECTION_SCHEMA);
  if (!result.valid) {
    throw new WebexPersonError(
      `Webex person collection response failed schema validation: ${result.errors.join("; ")}`,
    );
  }

  const items = (body as { items: unknown[] }).items;
  const person = items[0] as PersonRecord | undefined;

  if (person !== undefined) {
    const personResult = validateAgainstSchema(person, WEBEX_PERSON_SCHEMA);
    if (!personResult.valid) {
      throw new WebexPersonError(
        `Webex person record failed schema validation: ${personResult.errors.join("; ")}`,
      );
    }
  }

  if (
    !person ||
    !Array.isArray(person.emails) ||
    typeof person.emails[0] !== "string" ||
    person.emails[0].length === 0 ||
    typeof person.displayName !== "string" ||
    person.displayName.length === 0
  ) {
    throw new WebexPersonError(
      "Webex person record is missing required identity fields (emails, displayName)",
    );
  }

  return { personEmail: person.emails[0], displayName: person.displayName };
}

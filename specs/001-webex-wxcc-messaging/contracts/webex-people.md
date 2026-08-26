# Contract: Webex People

**Official OpenAPI source**: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
**Documentation**: https://developer.webex.com/docs/api/v1/people

## Lookup person

`GET https://webexapis.com/v1/people?email={email}`

The official response is `PersonCollectionResponse` with `items[]`. Resolve the Webex
sender to a person record and use its email and `displayName` for the business mapping:
`origin.id = personEmail`, `origin.name = displayName`.

Only the official response fields may be consumed; no local person DTO is sent externally.

## Post-Implementation Audit (2026-08-26)

Implemented in `src/integrations/webex/people.ts`. The official `Person` resource has no
top-level `personEmail` field; the sender's email is the first entry of its `emails[]` array.
`lookupPersonByEmail()` resolves `personEmail = items[0].emails[0]` and
`displayName = items[0].displayName`, matching deviations.md DEV-002's approved mapping. This
clarifies (rather than contradicts) the contract text above; no new deviation entry is required.

## Convergence Update (T056)

`lookupPersonByEmail()` now additionally validates the resolved `items[0]` record against a new
`WEBEX_PERSON_SCHEMA` (`src/contracts/validator.ts`), which declares every property of the
published `Person` resource (`id`, `emails`, `phoneNumbers`, `displayName`, `firstName`,
`lastName`, `orgId`, `roles`, `status`, `type`, etc.) as an optional, type-checked field, plus
`notFoundIds` on `WEBEX_PERSON_COLLECTION_SCHEMA`. `notFoundIds` is accepted as either an array
or `null` because the live Webex response can return `null` for this optional field. The published
`Person` schema declares no
`required` properties, so this validation only recognizes and type-checks the complete
published shape; it does not weaken the stricter, already-approved DEV-002 application
requirement (non-empty `emails[0]` and `displayName`) enforced immediately afterward in the same
function. This is the accepted validation boundary described in
`src/contracts/validator.ts`: the flat field-list validator cannot express "no properties are
required, and per-item array validation" the way a real JSON Schema engine would.

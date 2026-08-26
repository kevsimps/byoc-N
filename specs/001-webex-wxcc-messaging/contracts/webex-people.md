# Contract: Webex People

**Official OpenAPI source**: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
**Documentation**: https://developer.webex.com/docs/api/v1/people

## Lookup person

`GET https://webexapis.com/v1/people?email={email}`

The official response is `PersonCollectionResponse` with `items[]`. Resolve the Webex
sender to a person record and use its email and `displayName` for the business mapping:
`origin.id = personEmail`, `origin.name = displayName`.

Only the official response fields may be consumed; no local person DTO is sent externally.

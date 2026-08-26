<!--
Sync Impact Report
- Version change: uninitialized scaffold -> 1.0.0
- Modified principles: placeholder principles -> API-First Specification; Zero Known
  Vulnerabilities; Structured Observability by Default; POC Simplicity (YAGNI); Secure Auth
  & Secret Hygiene
- Added sections: Compliance and Technical Constraints; Development Workflow
- Removed sections: none
- Follow-up TODOs: none
-->

# BYOC Middleware Constitution

## Core Principles

### I. API-First Specification
All integrations with external services, including Webex and Webex Contact Center (WxCC),
MUST validate every endpoint against the official published OpenAPI specification at
https://github.com/webex/webex-openapi-specs before implementation begins. Code comments MUST
document each endpoint URL and its applicable specification source link. Any deviation from
the published specification MUST be explicitly approved and recorded in `deviations.md`
before the deviation is implemented. This prevents undocumented contract drift and
integration failures.

### II. Zero Known Vulnerabilities
All npm dependencies, including transitive dependencies, MUST pass
`npm audit --audit-level=moderate` with zero findings before merge. Medium, High, or Critical
vulnerabilities MUST be remediated, replaced, or have the affected feature deferred; an
exception requires explicit approval documented with its scope, rationale, and expiration.
This keeps releases within an auditable security baseline.

### III. Structured Observability by Default
Every API call, state transition, error, and significant decision MUST emit one JSON log entry
with a timestamp, operation name, success or failure outcome, relevant identifiers, and error
context when applicable. Secrets and tokens MUST be redacted. Silent failures are prohibited:
errors MUST be surfaced through the service's established error handling and represented in
structured logs. This makes production behavior diagnosable and operationally accountable.

### IV. POC Simplicity (YAGNI)
The middleware is a proof of concept, so every abstraction, dependency, and operational
mechanism MUST be justified by a concrete current requirement. Contributors MUST NOT add
premature abstractions, plugin architectures, or speculative generalization. The simplest
maintainable design that satisfies current requirements is the default, reducing delivery and
maintenance risk.

### V. Secure Auth & Secret Hygiene
Authentication MUST follow official Webex OAuth and token guidance and use the least
privilege scopes required by the integration. Credentials, tokens, and other secrets MUST be
provided through environment-based configuration or an approved secret manager, never
hard-coded or committed. Logs, test output, generated artifacts, and error messages MUST
strictly redact secrets. Authentication failures MUST be observable without exposing
credential material.

## Compliance and Technical Constraints

The service MUST remain compatible with the supported Node.js runtime and use documented,
reviewed configuration defaults. External-service contracts, required scopes, rate limits,
timeouts, retries, and webhook or event assumptions MUST be documented alongside the relevant
implementation. Changes affecting data handling MUST preserve least privilege, avoid
unnecessary retention, and comply with applicable organizational privacy and security policies.

## Development Workflow

Before implementation, contributors MUST identify affected external endpoints and verify them
against the official OpenAPI source. Changes MUST include automated tests appropriate to the
affected behavior, including contract or integration coverage for external-service boundaries
when those boundaries change. Pull requests MUST receive code review and MUST demonstrate
passing tests, lint or type checks configured by the repository, and
`npm audit --audit-level=moderate` with zero findings. Reviewers MUST verify constitution
compliance, structured logging, secret redaction, and documented deviations before approval.

## Governance

This constitution is the highest-priority development and compliance standard for the BYOC
Middleware project. When another document or practice conflicts with it, this constitution
prevails unless formally amended.

Amendments MUST be proposed in a reviewed change, identify affected principles and migration
impact, and receive approval from the project owners before merging. The amendment MUST update
the Sync Impact Report and last-amended date. Compliance MUST be reviewed during every pull
request and at least once per release; non-compliance blocks merge or release until corrected
or an approved, time-bounded exception is recorded.

The constitution uses semantic versioning:

- MAJOR increments represent backward-incompatible removals or redefinitions of principles.
- MINOR increments represent new principles or materially expanded governance requirements.
- PATCH increments represent clarifications, wording corrections, or other non-semantic
  refinements.

**Version**: 1.0.0 | **Ratified**: 2026-08-26 | **Last Amended**: 2026-08-26

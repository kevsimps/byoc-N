# Lab and Published Contract Deviations

This register is a pre-implementation gate. No external endpoint implementation may begin
while an applicable entry is unapproved or unresolved.

| ID | Difference | Impact | Approval | Resolution |
|---|---|---|---|---|
| DEV-001 | The lab guide's documentation URLs contain `/api/v1/...`, which is misleading because the published OpenAPI contract exposes the task API endpoints as `POST /v2/tasks` and `POST /v2/tasks/{taskId}/messages`. | Readers could mistake the documentation URL version for the API endpoint version. | **Approved by user 2026-08-26** | Use the published `/v2` paths and schemas; retain the lab guide only for business flow. |
| DEV-002 | The lab requires `origin.id = personEmail` and `origin.name = displayName`; these are application mappings rather than Webex Message fields. | Sender identity must be resolved before task creation. | **Approved by user 2026-08-26** | Resolve the Webex person and map only into official WxCC `origin` fields. |
| DEV-003 | Earlier planning narrowed root URLs to registrable domains only, conflicting with the approved service configuration rule. | The stricter rule would reject valid hosted service endpoints such as `https://api.example.com`. | **Rejected by user 2026-08-26** | Allow HTTPS service subdomains, but reject paths, queries, fragments, and non-HTTPS roots; use the corresponding secure websocket scheme for bridge roots. |

**Approval record**: Project owner, date, and approval references MUST be added to each
applicable row before implementation tasks begin. Rejected deviations remain documented for
traceability and MUST NOT be implemented.

# Lab and Published Contract Deviations

This register is a pre-implementation gate. No external endpoint implementation may begin
while an applicable entry is unapproved or unresolved.

| ID | Difference | Impact | Owner | Approval | Resolution |
|---|---|---|---|---|---|
| DEV-001 | The lab guide's documentation URLs contain `/api/v1/...`, which is misleading because the published OpenAPI contract exposes the task API endpoints as `POST /v2/tasks` and `POST /v2/tasks/{taskId}/messages`. | Readers could mistake the documentation URL version for the API endpoint version. | Project owner | **Approved by user 2026-08-26** | Use the published `/v2` paths and schemas; retain the lab guide only for business flow. |
| DEV-002 | The lab requires `origin.id = personEmail` and `origin.name = displayName`; these are application mappings rather than Webex Message fields. | Sender identity must be resolved before task creation. | Project owner | **Approved by user 2026-08-26** | Resolve the Webex person and map only into official WxCC `origin` fields. |
| DEV-003 | Earlier planning narrowed root URLs to registrable domains only, conflicting with the approved service configuration rule. | The stricter rule would reject valid hosted service endpoints such as `https://api.example.com`. | Project owner | **Rejected by user 2026-08-26** | Allow HTTPS service subdomains, but reject paths, queries, fragments, and non-HTTPS roots; use the corresponding secure websocket scheme for bridge roots. |

**Approval record**: Project owner, date, and approval references MUST be added to each
applicable row before implementation tasks begin. Rejected deviations remain documented for
traceability and MUST NOT be implemented.

## Post-Implementation Audit (2026-08-26)

All three entries carry an owner, an explicit approval/rejection decision, and a resolution
that was applied before the corresponding implementation task began (DEV-001/DEV-002 resolved
in `src/integrations/wxcc/tasks.ts` and `src/integrations/webex/people.ts`; DEV-003's rejection
is enforced by `src/config/root-url.ts`). No entry lacks sign-off; release is not blocked.

/**
 * WxCC Tasks API integration.
 *
 * Official OpenAPI source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
 * Documentation: https://developer.webex.com/webex-contact-center/docs/api/v1/tasks-call-control/create-task
 * Contract record: specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 *
 * `createTask` builds only the official `CreateTaskRequestV2` fields required for text-only
 * Custom Messaging (`origin`, `destination`, `channelType`, `channel`, `channelParams`) and
 * introduces no local, lab-only, or simplified DTO fields (FR-005, FR-021). A `201` or `202`
 * response is
 * provisional until the corresponding `task:new`/`task:failed` lifecycle event is observed
 * (see `../../messaging/task-lifecycle.ts` and `../../messaging/wxcc-events.ts`).
 */

import { WXCC_CREATE_TASK_RESPONSE_SCHEMA, WXCC_TASK_MESSAGE_RESPONSE_SCHEMA, validateAgainstSchema } from "../../contracts/validator.ts";

export class WxccTaskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WxccTaskError";
  }
}

export interface CreateTaskParams {
  apiRootUrl: string;
  accessToken: string;
  channel: string;
  businessAddress: string;
  /** Mapped from the resolved Webex sender's `personEmail` (deviations.md DEV-002). */
  originId: string;
  /** Mapped from the resolved Webex sender's `displayName` (deviations.md DEV-002). */
  originName: string;
  /** Webex message ID, used as the official `channelParams.message.aliasId`. */
  messageId: string;
  messageText: string;
  messageTimestampMs: number;
  fetchImpl?: typeof fetch;
}

/**
 * `POST {apiRootUrl}/v2/tasks`
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
 * Returns the created task's official `data.id` on a successful `201` or `202` response.
 */
export async function createTask(params: CreateTaskParams): Promise<string> {
  const {
    apiRootUrl,
    accessToken,
    channel,
    businessAddress,
    originId,
    originName,
    messageId,
    messageText,
    messageTimestampMs,
    fetchImpl = fetch,
  } = params;

  const requestBody = {
    origin: { id: originId, name: originName },
    destination: { id: businessAddress, type: "businessAddress" },
    channelType: "customMessaging",
    channel,
    channelParams: {
      type: "text",
      message: {
        aliasId: messageId,
        text: messageText,
        timestamp: messageTimestampMs,
      },
    },
  };

  const response = await fetchImpl(`${apiRootUrl}/v2/tasks`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody),
  });

  if (response.status !== 201 && response.status !== 202) {
    throw new WxccTaskError(`WxCC POST /v2/tasks failed with status ${response.status}`);
  }

  const body: unknown = await response.json();
  const result = validateAgainstSchema(body, WXCC_CREATE_TASK_RESPONSE_SCHEMA);
  if (!result.valid) {
    throw new WxccTaskError(
      `WxCC create-task response failed schema validation: ${result.errors.join("; ")}`,
    );
  }

  return (body as { data: { id: string } }).data.id;
}

export interface AppendTaskMessageParams {
  apiRootUrl: string;
  accessToken: string;
  taskId: string;
  messageId: string;
  messageText: string;
  messageTimestampMs: number;
  fetchImpl?: typeof fetch;
}

/**
 * `POST {apiRootUrl}/v2/tasks/{taskId}/messages`
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
 * Documentation: https://developer.webex.com/webex-contact-center/docs/api/v1/tasks-call-control/task-messages
 * Contract record: specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 *
 * Sends the official text-only `TaskMessageRequest` (`mediaType: customMessaging`,
 * `channelParams.type: text`, `channelParams.message`). A successful acceptance is `202`;
 * the corresponding `task-message:appended`/`task-message:append-failed` lifecycle event is
 * the authoritative outcome (see `../../messaging/wxcc-events.ts`).
 */
export async function appendTaskMessage(params: AppendTaskMessageParams): Promise<string> {
  const {
    apiRootUrl,
    accessToken,
    taskId,
    messageId,
    messageText,
    messageTimestampMs,
    fetchImpl = fetch,
  } = params;

  const requestBody = {
    mediaType: "customMessaging",
    channelParams: {
      type: "text",
      message: {
        aliasId: messageId,
        text: messageText,
        timestamp: messageTimestampMs,
      },
    },
  };

  const response = await fetchImpl(
    `${apiRootUrl}/v2/tasks/${encodeURIComponent(taskId)}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    },
  );

  if (response.status !== 202) {
    throw new WxccTaskError(
      `WxCC POST /v2/tasks/{taskId}/messages failed with status ${response.status}`,
    );
  }

  const body: unknown = await response.json();
  const result = validateAgainstSchema(body, WXCC_TASK_MESSAGE_RESPONSE_SCHEMA);
  if (!result.valid) {
    throw new WxccTaskError(
      `WxCC task-message response failed schema validation: ${result.errors.join("; ")}`,
    );
  }

  return (body as { data: { id: string } }).data.id;
}

/**
 * Service bootstrap: configuration loading, readiness state, graceful shutdown, and the
 * top-level error boundary. Wires the US1-US3 inbound Webex/WxCC orchestration and the US4
 * hook-to-socket bridge transport that supplies its events.
 */

import { loadEnvFile, loadConfig, type Config } from "./config/index.ts";
import { logEvent } from "./observability/logger.ts";
import { ConversationStore } from "./state/conversation-store.ts";
import { WxccAuthManager } from "./integrations/wxcc/auth.ts";
import { processInboundWebexEvent } from "./messaging/inbound-webex.ts";
import { processInboundWxccEvent } from "./messaging/wxcc-events.ts";
import { BridgeSocketClient, type BridgeEventEnvelope } from "./integrations/bridge/socket.ts";

export interface ServiceHandle {
  config: Config;
  conversationStore: ConversationStore;
  wxccAuth: WxccAuthManager;
  bridgeSocket: BridgeSocketClient;
  isReady(): boolean;
  shutdown(signal: string): void;
  /** Dispatches one bridge-delivered Webex webhook payload through the US1-US3 inbound flow. */
  handleInboundWebexEvent(eventId: string, payload: unknown): Promise<void>;
  /** Dispatches one bridge-delivered WxCC BYOC2 event through the lifecycle/task-message flow. */
  handleInboundWxccEvent(eventId: string, payload: unknown): void;
}

/**
 * Distinguishes a bridge-delivered Webex Messaging webhook payload
 * (`{ resource: "messages", event: "created", ... }`) from a WxCC BYOC2 event
 * (`{ specversion, type, source, data, ... }`) so the same bridge envelope stream can carry
 * both, per FR-001/FR-008 and docs/hook-to-socket-spec.md (`payload` is opaque to the bridge).
 */
function isWxccByoc2Event(payload: unknown): boolean {
  return (
    payload !== null &&
    typeof payload === "object" &&
    typeof (payload as { specversion?: unknown }).specversion === "string"
  );
}

let readyState = false;

/** True once configuration is valid and the required bridge socket is connected (FR-007/SC-007). */
export function isReady(): boolean {
  return readyState;
}

/** Test-only helper to reset readiness between bootstrap invocations. */
export function setReadyForTesting(value: boolean): void {
  readyState = value;
}

let shutdownRequested = false;

/**
 * Boots the service: loads `.env`, validates configuration, constructs the in-memory
 * conversation store, connects the required hook-to-socket bridge, installs the top-level
 * error boundary, and installs graceful-shutdown signal handlers. Readiness becomes `true`
 * only once the bridge websocket connects (docs/hook-to-socket-spec.md, "Open the websocket
 * before advertising the service as ready to receive bridge events").
 */
export async function bootstrap(): Promise<ServiceHandle> {
  loadEnvFile();

  let config: Config;
  try {
    config = loadConfig();
  } catch (error) {
    logEvent({ operation: "service.bootstrap", outcome: "failure", error });
    throw error;
  }

  logEvent({ operation: "service.bootstrap", outcome: "success" });

  const conversationStore = new ConversationStore();
  const wxccAuth = new WxccAuthManager(
    { webexApiRootUrl: config.webex.apiRootUrl, clientId: config.wxcc.clientId, clientSecret: config.wxcc.clientSecret },
    config.wxcc.refreshToken,
  );

  const inboundDeps = { config, conversationStore, wxccAuth };
  const wxccEventDeps = { conversationStore, config };

  const handleInboundWebexEvent = (eventId: string, payload: unknown): Promise<void> =>
    processInboundWebexEvent(inboundDeps, eventId, payload);
  const handleInboundWxccEvent = (eventId: string, payload: unknown): Promise<void> =>
    processInboundWxccEvent(wxccEventDeps, eventId, payload);

  const bridgeSocket = new BridgeSocketClient({
    wsBaseUrl: config.bridge.wsBaseUrl,
    pairId: config.bridge.pairId,
    initialReconnectDelayMs: config.bridge.reconnectDelayMs,
    onReadyChange: (connected) => {
      readyState = connected && !shutdownRequested;
    },
    onEnvelope: async (envelope: BridgeEventEnvelope) => {
      if (isWxccByoc2Event(envelope.payload)) {
        await handleInboundWxccEvent(envelope.eventId, envelope.payload);
      } else {
        await handleInboundWebexEvent(envelope.eventId, envelope.payload);
      }
    },
  });

  process.on("uncaughtException", (error) => {
    logEvent({ operation: "service.uncaughtException", outcome: "failure", error });
  });
  process.on("unhandledRejection", (reason) => {
    logEvent({ operation: "service.unhandledRejection", outcome: "failure", error: reason });
  });

  const shutdown = (signal: string): void => {
    if (shutdownRequested) {
      return;
    }
    shutdownRequested = true;
    readyState = false;
    bridgeSocket.stop();
    logEvent({ operation: "service.shutdown", outcome: "success", signal });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  // Readiness starts false and flips true only via `onReadyChange` above once the bridge
  // socket actually connects; the bridge does not replay events after a disconnect, so no
  // additional recovery/backfill is assumed here (docs/hook-to-socket-spec.md).
  readyState = false;
  bridgeSocket.connect();

  return {
    config,
    conversationStore,
    wxccAuth,
    bridgeSocket,
    isReady,
    shutdown,
    handleInboundWebexEvent,
    handleInboundWxccEvent,
  };
}

if (import.meta.main) {
  bootstrap().catch((error) => {
    logEvent({ operation: "service.bootstrap", outcome: "failure", error });
    process.exitCode = 1;
  });
}

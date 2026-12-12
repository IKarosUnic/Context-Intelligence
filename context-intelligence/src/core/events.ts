/**
 * Trigger event validation (step 2.6).
 *
 * Events are untrusted input. This module accepts only the documented product
 * events, extracts only an id, and never treats the payload as proof of access
 * or as proof of current content. The payload supplies an id; the app then
 * re-reads the source before it makes any statement about it.
 *
 * No text from the payload is stored or logged. Rejections carry a reason code.
 */

import { sha256Hex } from "./sha256";
import { POLICY_V1 } from "./policy";
import type { SignalType } from "./types";

export const JIRA_EVENT_TYPES = [
  "avi:jira:created:issue",
  "avi:jira:updated:issue",
  "avi:jira:deleted:issue",
] as const;

/**
 * `avi:confluence:deleted:page` is deliberately absent: the platform requires
 * `write:confluence-content` for it, outside the approved read-only scope set.
 * Such an event is rejected as `UNSUPPORTED_EVENT`.
 */
export const CONFLUENCE_EVENT_TYPES = [
  "avi:confluence:created:page",
  "avi:confluence:updated:page",
] as const;

export type JiraEventType = (typeof JIRA_EVENT_TYPES)[number];
export type ConfluenceEventType = (typeof CONFLUENCE_EVENT_TYPES)[number];
export type TriggerEventType = JiraEventType | ConfluenceEventType;

export type Product = "jira" | "confluence";

export type EventRejectReason =
  | "INVALID_PAYLOAD"
  | "UNSUPPORTED_EVENT"
  | "INVALID_SOURCE_ID"
  | "NO_INSTALL_CONTEXT"
  | "TENANT_MISMATCH"
  | "PAYLOAD_TOO_LARGE";

export interface ParsedEvent {
  product: Product;
  eventType: TriggerEventType;
  signalType: SignalType;
  /** Issue key for Jira, page id for Confluence. Never a title. */
  sourceId: string;
  /** `jira:PROJ-42` or `page:12345`. */
  sourceRef: string;
  deleted: boolean;
  cloudId: string;
}

export type ParseResult =
  | { ok: true; event: ParsedEvent }
  | { ok: false; reason: EventRejectReason };

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const PAGE_ID = /^\d{1,20}$/;
const CLOUD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTALL_ARI = /^ari:cloud:(?:jira|confluence):[^/]*:site\/([0-9a-f-]{36})$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Installation id from a Forge context value: a bare cloudId or an install ARI.
 * Returns null rather than guessing, so the caller can degrade honestly.
 */
export function cloudIdFromContext(value: unknown): string | null {
  const text = str(value);
  if (text === null) {
    return null;
  }
  if (CLOUD_ID.test(text)) {
    return text;
  }
  const match = INSTALL_ARI.exec(text);
  return match?.[1] ?? null;
}

function signalTypeOf(eventType: TriggerEventType): SignalType {
  if (eventType.endsWith(":created:issue") || eventType.endsWith(":created:page")) {
    return "created";
  }
  if (eventType.endsWith(":deleted:issue")) {
    return "deleted";
  }
  return "updated";
}

function isTriggerEventType(value: string): value is TriggerEventType {
  return (
    (JIRA_EVENT_TYPES as readonly string[]).includes(value) ||
    (CONFLUENCE_EVENT_TYPES as readonly string[]).includes(value)
  );
}

/**
 * Validate a Forge product event.
 *
 * `raw` is the first argument Forge passes to a trigger handler. The expected
 * `cloudId` comes from the function context; if the event names a different
 * installation, the event is rejected (TENANT_MISMATCH), not processed.
 */
export function parseTriggerEvent(raw: unknown, expectedCloudId: string): ParseResult {
  if (!isRecord(raw)) {
    return { ok: false, reason: "INVALID_PAYLOAD" };
  }
  const eventType = str(raw.eventType);
  if (eventType === null || !isTriggerEventType(eventType)) {
    return { ok: false, reason: "UNSUPPORTED_EVENT" };
  }
  if (expectedCloudId.length === 0 || !CLOUD_ID.test(expectedCloudId)) {
    return { ok: false, reason: "NO_INSTALL_CONTEXT" };
  }

  const fromEvent = cloudIdFromContext(raw.cloudId ?? raw.installContext ?? raw.installation);
  if (fromEvent !== null && fromEvent.toLowerCase() !== expectedCloudId.toLowerCase()) {
    return { ok: false, reason: "TENANT_MISMATCH" };
  }

  const product: Product = eventType.startsWith("avi:jira:") ? "jira" : "confluence";

  if (product === "jira") {
    const issue = isRecord(raw.issue) ? raw.issue : null;
    const key = issue === null ? null : str(issue.key)?.toUpperCase() ?? null;
    if (key === null || !ISSUE_KEY.test(key)) {
      return { ok: false, reason: "INVALID_SOURCE_ID" };
    }
    return {
      ok: true,
      event: {
        product,
        eventType,
        signalType: signalTypeOf(eventType),
        sourceId: key,
        sourceRef: `jira:${key}`,
        deleted: eventType === "avi:jira:deleted:issue",
        cloudId: expectedCloudId,
      },
    };
  }

  // The documented payload for page events carries the page under `content`
  // (https://developer.atlassian.com/platform/forge/events-reference/confluence):
  // `{ eventType, content: { id, type: "page", ... } }`. The older `page`
  // shape is kept as a fallback so a legacy payload still parses.
  const page =
    (isRecord(raw.content) ? raw.content : null) ?? (isRecord(raw.page) ? raw.page : null);
  const rawId = page === null ? null : page.id;
  const id =
    typeof rawId === "number" && Number.isInteger(rawId) && rawId > 0
      ? String(rawId)
      : str(rawId);
  if (id === null || !PAGE_ID.test(id)) {
    return { ok: false, reason: "INVALID_SOURCE_ID" };
  }
  return {
    ok: true,
    event: {
      product,
      eventType,
      signalType: signalTypeOf(eventType),
      sourceId: id,
      sourceRef: `page:${id}`,
      // No Confluence delete event is accepted, so a page is never deleted here.
      deleted: false,
      cloudId: expectedCloudId,
    },
  };
}

/** Cheap size guard before any parsing or storage work. */
export function eventPayloadSize(raw: unknown): number {
  try {
    return JSON.stringify(raw)?.length ?? 0;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function isPayloadWithinLimit(raw: unknown): boolean {
  return eventPayloadSize(raw) <= POLICY_V1.maxEventPayloadChars;
}

/**
 * `{product}:{sourceId}:{contentHash}`.
 *
 * L5: the key covers the content state, not the event name. A `created` that
 * arrives after an `updated` for the same content, a delayed copy, or a retry
 * from the dead-letter queue all describe one state and give one signal, one
 * impact report and one audit row. The event name stays on the signal row as
 * history; it does not create a second state.
 */
export function idempotencyKeyFor(input: {
  product: Product;
  sourceId: string;
  contentHash: string;
  /** Kept in the signature for callers; not part of the key. */
  eventType?: TriggerEventType;
}): string {
  return `${input.product}:${input.sourceId}:${input.contentHash}`;
}

/** Stable, key-safe signal id. Short enough for the 500-char key limit. */
export function signalIdFor(idempotencyKey: string): string {
  return `sig:${sha256Hex(idempotencyKey).slice(0, 40)}`;
}

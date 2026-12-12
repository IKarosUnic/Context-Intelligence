/**
 * Trigger event validation tests (step 2.6, part A).
 * The payload gives an id only. Rejections carry a code, never payload text.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cloudIdFromContext,
  idempotencyKeyFor,
  isPayloadWithinLimit,
  parseTriggerEvent,
  signalIdFor,
} from "../src/core/events.ts";

const CLOUD = "11111111-2222-4333-8444-555555555555";

const jiraIssueEvent = {
  eventType: "avi:jira:updated:issue",
  cloudId: CLOUD,
  issue: { id: "10001", key: "PROJ-42" },
};

// Documented Confluence page payload: the page object is `content`
// (developer.atlassian.com/platform/forge/events-reference/confluence).
const pageEvent = {
  eventType: "avi:confluence:updated:page",
  cloudId: CLOUD,
  content: { id: "12345", type: "page", version: { number: 4 } },
};

test("a valid Jira event gives a key and an updated signal", () => {
  const parsed = parseTriggerEvent(jiraIssueEvent, CLOUD);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }
  assert.equal(parsed.event.product, "jira");
  assert.equal(parsed.event.sourceId, "PROJ-42");
  assert.equal(parsed.event.sourceRef, "jira:PROJ-42");
  assert.equal(parsed.event.signalType, "updated");
  assert.equal(parsed.event.deleted, false);
});

test("a valid page event accepts the documented `content.id` and the legacy `page.id`", () => {
  const numeric = parseTriggerEvent(pageEvent, CLOUD);
  const legacy = parseTriggerEvent({
    eventType: "avi:confluence:updated:page",
    cloudId: CLOUD,
    page: { id: 12345 },
  }, CLOUD);
  assert.equal(numeric.ok, true);
  assert.equal(legacy.ok, true);
  if (numeric.ok) {
    assert.equal(numeric.event.sourceRef, "page:12345");
  }
});

test("a created or deleted event sets the matching signal type", () => {
  const created = parseTriggerEvent({ ...pageEvent, eventType: "avi:confluence:created:page" }, CLOUD);
  const deleted = parseTriggerEvent({ ...jiraIssueEvent, eventType: "avi:jira:deleted:issue" }, CLOUD);
  assert.equal(created.ok && created.event.signalType, "created");
  assert.equal(deleted.ok && deleted.event.deleted, true);
});

test("an unknown or removed event type is unsupported, not processed", () => {
  for (const eventType of [
    "avi:jira:worklog:updated",
    // Removed on purpose: the platform requires write:confluence-content.
    "avi:confluence:deleted:page",
  ]) {
    const parsed = parseTriggerEvent({ ...pageEvent, eventType }, CLOUD);
    assert.equal(parsed.ok, false, `${eventType} must be rejected`);
    if (!parsed.ok) {
      assert.equal(parsed.reason, "UNSUPPORTED_EVENT");
    }
  }
});

test("a bad or missing id is rejected", () => {
  for (const issue of [{}, { key: "not a key" }, { key: 42 }]) {
    const parsed = parseTriggerEvent({ ...jiraIssueEvent, issue }, CLOUD);
    assert.equal(parsed.ok, false);
  }
  for (const content of [{}, { id: "abc" }, { id: -1 }]) {
    const parsed = parseTriggerEvent({ ...pageEvent, content }, CLOUD);
    assert.equal(parsed.ok, false);
  }
});

test("an event from another installation is rejected", () => {
  const parsed = parseTriggerEvent(
    { ...jiraIssueEvent, cloudId: "99999999-8888-4777-8666-555555555555" },
    CLOUD,
  );
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.equal(parsed.reason, "TENANT_MISMATCH");
  }
});

test("no installation context means no processing", () => {
  const parsed = parseTriggerEvent(jiraIssueEvent, "");
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.equal(parsed.reason, "NO_INSTALL_CONTEXT");
  }
});

test("a cloud id is read from a bare id or an install ARI, never guessed", () => {
  assert.equal(cloudIdFromContext(CLOUD), CLOUD);
  assert.equal(cloudIdFromContext(`ari:cloud:jira::site/${CLOUD}`), CLOUD);
  assert.equal(cloudIdFromContext(`ari:cloud:confluence::site/${CLOUD}`), CLOUD);
  assert.equal(cloudIdFromContext("not-an-id"), null);
  assert.equal(cloudIdFromContext(undefined), null);
});

test("an oversized payload is refused before parsing", () => {
  const huge = { eventType: "avi:jira:updated:issue", issue: { key: "PROJ-42" }, pad: "x".repeat(1_100_000) };
  assert.equal(isPayloadWithinLimit(huge), false);
  assert.equal(isPayloadWithinLimit(jiraIssueEvent), true);
});

test("the same content gives the same signal id, whatever the event name", () => {
  const key = idempotencyKeyFor({
    product: "confluence",
    sourceId: "12345",
    contentHash: "a".repeat(64),
    eventType: "avi:confluence:updated:page",
  });
  assert.equal(key, `confluence:12345:${"a".repeat(64)}`);
  // L5: `created` after `updated` for one content state is the same signal.
  const created = idempotencyKeyFor({
    product: "confluence",
    sourceId: "12345",
    contentHash: "a".repeat(64),
    eventType: "avi:confluence:created:page",
  });
  assert.equal(key, created);
  assert.equal(signalIdFor(key), signalIdFor(key));
  const other = idempotencyKeyFor({
    product: "confluence",
    sourceId: "12345",
    contentHash: "b".repeat(64),
    eventType: "avi:confluence:updated:page",
  });
  assert.notEqual(signalIdFor(key), signalIdFor(other));
  assert.match(signalIdFor(key), /^sig:[0-9a-f]{40}$/);
});

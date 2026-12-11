/**
 * L3 concurrency, sharding and dead-letter tests.
 *
 * These tests use the in-memory backend and an instant sleep, so the retry
 * loop runs its real code path without waiting. Nothing here touches Forge.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createEntityStore,
  OccConflictError,
  byteSize,
} from "../src/adapters/store.ts";
import { createRepositories } from "../src/adapters/repositories.ts";
import { createDlq, dlqIdFor } from "../src/adapters/dlq.ts";
import { runScheduledSweep } from "../src/adapters/scheduledTrigger.ts";
import { fixedClock } from "../src/core/hooks.ts";
import { POLICY_V1 } from "../src/core/policy.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";

const NOW = "2026-12-11T09:00:00.000Z";
const CLOUD = "c1";

function makeStore(extra: { random?: () => number } = {}) {
  const backend = createFakeStorage();
  const store = createEntityStore({
    backend,
    cloudId: CLOUD,
    clock: fixedClock(NOW),
    sleep: async () => undefined,
    random: extra.random ?? (() => 0.5),
  });
  return { backend, store };
}

/** Counter record, small enough to stay a single row. */
interface Counter extends Record<string, unknown> {
  cloudId: string;
  id: string;
  n: number;
  writers?: string[];
}

test("OCC: two parallel updates on one row keep both writes", async () => {
  const { store } = makeStore();
  await store.put("ci-edge", "e1", { cloudId: CLOUD, id: "e1", n: 0 });

  await Promise.all([
    store.updateWithRetry<Counter>("ci-edge", "e1", (current) => ({
      ...(current as Counter),
      n: (current as Counter).n + 1,
      writers: [...((current as Counter).writers ?? []), "a"],
    })),
    store.updateWithRetry<Counter>("ci-edge", "e1", (current) => ({
      ...(current as Counter),
      n: (current as Counter).n + 1,
      writers: [...((current as Counter).writers ?? []), "b"],
    })),
  ]);

  const stored = await store.get<Counter>("ci-edge", "e1");
  assert.equal(stored?.n, 2);
  assert.deepEqual([...(stored?.writers ?? [])].sort(), ["a", "b"]);
});

test("OCC: five parallel updates lose no increment", async () => {
  const { store } = makeStore();
  await store.put("ci-impact", "i1", { cloudId: CLOUD, id: "i1", n: 0 });
  await Promise.all(
    Array.from({ length: 5 }, () =>
      store.updateWithRetry<Counter>("ci-impact", "i1", (current) => ({
        ...(current as Counter),
        n: (current as Counter).n + 1,
      })),
    ),
  );
  assert.equal((await store.get<Counter>("ci-impact", "i1"))?.n, 5);
});

test("OCC: a stale expectedEtag is rejected after bounded retries", async () => {
  const { store } = makeStore();
  await store.put("ci-edge", "e1", { cloudId: CLOUD, id: "e1", n: 0 });
  const versionBefore = await store.getVersion("ci-edge", "e1");
  await assert.rejects(
    () =>
      store.updateWithRetry<Counter>(
        "ci-edge",
        "e1",
        () => ({ cloudId: CLOUD, id: "e1", n: 1 }),
        { expectedEtag: "not-the-current-etag", maxAttempts: 2 },
      ),
    (error: unknown) => error instanceof OccConflictError,
  );
  assert.equal((await store.get<Counter>("ci-edge", "e1"))?.n, 0, "a rejected update writes nothing");
  assert.equal((await store.getVersion("ci-edge", "e1"))?.etag, versionBefore?.etag);
});

test("OCC: a mutator that returns null skips the write", async () => {
  const { store } = makeStore();
  await store.put("ci-gap", "g1", { cloudId: CLOUD, id: "g1" });
  const versionBefore = await store.getVersion("ci-gap", "g1");
  const result = await store.updateWithRetry("ci-gap", "g1", () => null);
  assert.equal(result.value, null);
  assert.equal((await store.getVersion("ci-gap", "g1"))?.etag, versionBefore?.etag);
});

test("OCC: version metadata is stored, monotonic and never leaks to the caller", async () => {
  const { store } = makeStore();
  const first = await store.putVersioned("ci-assessment", "jira:X-1", {
    cloudId: CLOUD,
    id: "asm:jira:X-1",
    state: "unknown",
  });
  const second = await store.putVersioned("ci-assessment", "jira:X-1", {
    cloudId: CLOUD,
    id: "asm:jira:X-1",
    state: "ready",
  });
  assert.equal(first.rev, 1);
  assert.equal(second.rev, 2);
  assert.notEqual(first.etag, second.etag);
  const row = await store.get<Record<string, unknown>>("ci-assessment", "jira:X-1");
  assert.deepEqual(row, { cloudId: CLOUD, id: "asm:jira:X-1", state: "ready" });
  assert.equal((await store.getVersion("ci-assessment", "jira:X-1"))?.etag, second.etag);
});

function bigRow(rows: number, textChars: number): Record<string, unknown> {
  return {
    cloudId: CLOUD,
    id: "sections:page:999",
    sourceId: "page:999",
    contentHash: "h1",
    sections: Array.from({ length: rows }, (_, index) => ({
      sectionId: `sec:${index}`,
      headingPath: [`Heading ${index}`],
      level: 1,
      blockHashes: [`b${index}`],
      text: "x".repeat(textChars),
      normative: false,
      criteria: [],
      blocks: [],
    })),
    truncated: false,
    builtAt: NOW,
  };
}

test("sharding: a row above the threshold is split and read back as one value", async () => {
  const { store, backend } = makeStore();
  const value = bigRow(600, 400);
  assert.ok(byteSize(value) > POLICY_V1.maxShardThresholdBytes, "fixture must be large");

  await store.put("ci-section", "page:999", value);

  const stored = await store.get<Record<string, unknown>>("ci-section", "page:999");
  assert.deepEqual(stored, value);
  assert.ok(backend.rows.size > 1, "the row is split across several keys");
  for (const row of backend.rows.values()) {
    assert.ok(byteSize(row) <= POLICY_V1.maxValueBytes, "every chunk fits one value");
  }
  const manifest = backend.rows.get("ci-section:page:999") as Record<string, unknown>;
  assert.equal(typeof manifest.__shard, "object");
});

test("sharding: list reassembles a sharded row and hides chunk keys", async () => {
  const { store } = makeStore();
  const value = bigRow(600, 400);
  await store.put("ci-section", "page:999", value);
  const listed = await store.list<Record<string, unknown>>("ci-section", "");
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.sourceId, "page:999");
  assert.deepEqual((listed[0] as { sections: unknown[] }).sections.length, 600);
});

test("sharding: a smaller rewrite removes the leftover chunks", async () => {
  const { store, backend } = makeStore();
  await store.put("ci-section", "page:999", bigRow(600, 400));
  assert.ok(backend.rows.size > 1);
  await store.put("ci-section", "page:999", bigRow(2, 10));
  assert.equal(backend.rows.size, 1, "only the manifest row remains");
  const stored = await store.get<{ sections: unknown[] }>("ci-section", "page:999");
  assert.equal(stored?.sections.length, 2);
});

test("sharding: remove deletes the manifest and every chunk", async () => {
  const { store, backend } = makeStore();
  await store.put("ci-section", "page:999", bigRow(600, 400));
  assert.ok(backend.rows.size > 1);
  await store.remove("ci-section", "page:999");
  assert.equal(backend.rows.size, 0);
  assert.equal(await store.get("ci-section", "page:999"), undefined);
});

test("sharding: the repositories read a large section tree through the shard", async () => {
  const { store } = makeStore();
  const repos = createRepositories(store);
  const tree = bigRow(600, 400) as never;
  await repos.sections.save(tree);
  const loaded = await repos.sections.get("page:999");
  assert.equal(loaded?.sections.length, 600);
});

test("sharding: an unchanged rewrite keeps the same etag", async () => {
  const { store } = makeStore();
  const value = bigRow(600, 400);
  const first = await store.putVersioned("ci-section", "page:999", value);
  const second = await store.putVersioned("ci-section", "page:999", value);
  assert.equal(first.etag, second.etag);
  assert.equal(second.rev, 2);
});

test("sharding: a lock row is never returned as an entity", async () => {
  const { store, backend } = makeStore();
  await store.put("ci-section", "page:1", { cloudId: CLOUD, id: "sections:page:1", sections: [] });
  await backend.put("ci-section:page:1#lock", {
    cloudId: CLOUD,
    __lock: true,
    expiresAt: "2026-12-11T09:00:05.000Z",
  });
  const listed = await store.list("ci-section", "");
  assert.equal(listed.length, 1);
  assert.equal((listed[0] as { id?: string }).id, "sections:page:1");
});

test("DLQ: one row per failure kind, with attempts, backoff and a due time", async () => {
  const { store } = makeStore({ random: () => 0 });
  const dlq = createDlq({ store, random: () => 0 });
  const input = {
    sourceRef: "page:12345",
    sourceId: "12345",
    product: "confluence" as const,
    eventType: "avi:confluence:updated:page",
    reason: "READ_UNAVAILABLE",
    now: NOW,
  };

  const first = await dlq.enqueue(input);
  assert.equal(first.attempts, 1);
  assert.equal(first.status, "pending");
  assert.ok(first.nextAttemptAt > NOW, "the first retry is in the future");

  const second = await dlq.enqueue(input);
  assert.equal(second.attempts, 2);
  assert.equal(second.firstFailedAt, first.firstFailedAt);
  assert.ok(second.nextAttemptAt > first.nextAttemptAt, "backoff grows");
  assert.equal((await dlq.list()).rows.length, 1, "a repeat failure does not add a row");
  assert.equal(dlqIdFor(input), first.id);
});

test("DLQ: only due rows are retried, and a success marks the row resolved", async () => {
  const { store } = makeStore();
  const dlq = createDlq({ store, random: () => 0 });
  const entry = await dlq.enqueue({
    sourceRef: "jira:X-1",
    sourceId: "X-1",
    product: "jira",
    eventType: "avi:jira:updated:issue",
    reason: "STORAGE_UNAVAILABLE",
    now: NOW,
  });
  assert.equal((await dlq.listDue(NOW)).rows.length, 0);
  const due = await dlq.listDue("2026-12-11T10:00:00.000Z");
  assert.equal(due.rows.length, 1);

  const result = await dlq.sweep("2026-12-11T10:00:00.000Z", async (item) => item.id === entry.id);
  assert.equal(result.resolved, 1);
  assert.equal((await dlq.get(entry.id))?.status, "resolved");
  assert.equal((await dlq.listDue("2026-12-12T10:00:00.000Z")).rows.length, 0);
});

test("DLQ: retries stop at the cap and the row becomes exhausted", async () => {
  const { store } = makeStore();
  const dlq = createDlq({ store, random: () => 0 });
  const entry = await dlq.enqueue({
    sourceRef: "page:7",
    sourceId: "7",
    product: "confluence",
    eventType: "avi:confluence:updated:page",
    reason: "READ_FORBIDDEN",
    now: NOW,
  });

  let clock = "2026-12-11T10:00:00.000Z";
  for (let attempt = entry.attempts; attempt < POLICY_V1.deadLetterMaxAttempts; attempt += 1) {
    await dlq.sweep(clock, async () => false);
    clock = new Date(Date.parse(clock) + 4 * 3_600_000).toISOString();
  }

  const stored = await dlq.get(entry.id);
  assert.equal(stored?.status, "exhausted");
  assert.equal(stored?.attempts, POLICY_V1.deadLetterMaxAttempts);
  assert.equal((await dlq.listDue(clock)).rows.length, 0, "an exhausted row is not retried");
});

test("scheduled sweep: dead letters are retried and retention still runs", async () => {
  const { store } = makeStore();
  const repos = createRepositories(store);
  const dlq = createDlq({ store, random: () => 0 });
  await dlq.enqueue({
    sourceRef: "jira:X-2",
    sourceId: "X-2",
    product: "jira",
    eventType: "avi:jira:updated:issue",
    reason: "READ_UNAVAILABLE",
    now: NOW,
  });

  const seen: string[] = [];
  const report = await runScheduledSweep({
    store,
    repos,
    now: "2026-12-11T12:00:00.000Z",
    dlq,
    reprocess: async (item) => {
      seen.push(item.sourceRef);
      return true;
    },
  });

  assert.deepEqual(seen, ["jira:X-2"]);
  assert.equal(report.dlq?.resolved, 1);
  assert.notEqual(report.retention, null);
  assert.equal(report.cloudId, CLOUD);
});

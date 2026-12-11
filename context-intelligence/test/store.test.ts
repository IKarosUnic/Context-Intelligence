/** Store and audit tests K6–K8, plus append-only audit (TASK_2_TEST_PLAN.md 4). */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createEntityStore, StoreError } from "../src/adapters/store.ts";
import { appendAudit, buildAuditRecord } from "../src/core/audit.ts";
import { fixedClock, sequentialIds } from "../src/core/hooks.ts";
import { POLICY_V1 } from "../src/core/policy.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";

const NOW = "2026-12-10T09:00:00.000Z";
const CLOUD = "cloud-1";

function makeStore() {
  const backend = createFakeStorage();
  const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
  return { backend, store };
}

test("K6: a value over 240 KiB is rejected before any write", async () => {
  const { backend, store } = makeStore();
  const big = "x".repeat(POLICY_V1.maxValueBytes + 100);
  await assert.rejects(
    () => store.put("ci-source", "jira:PROJ-1", { cloudId: CLOUD, id: "jira:PROJ-1", excerpt: big }),
    (error: unknown) => error instanceof StoreError && error.code === "VALUE_TOO_LARGE",
  );
  assert.equal(backend.writes, 0);
});

test("K7: a key over 500 chars is rejected", async () => {
  const { store } = makeStore();
  await assert.rejects(
    () => store.put("ci-source", "x".repeat(495), { cloudId: CLOUD }),
    (error: unknown) => error instanceof StoreError && error.code === "KEY_TOO_LONG",
  );
});

test("K7: keys outside the documented pattern are rejected", async () => {
  const { store } = makeStore();
  await assert.rejects(
    () => store.put("ci-source", "bad/key", { cloudId: CLOUD }),
    (error: unknown) => error instanceof StoreError && error.code === "KEY_INVALID",
  );
});

test("K7: very deep objects are rejected", async () => {
  const { store } = makeStore();
  let nested: Record<string, unknown> = { value: 1 };
  for (let i = 0; i < 40; i += 1) {
    nested = { child: nested };
  }
  await assert.rejects(
    () => store.put("ci-source", "jira:PROJ-2", { cloudId: CLOUD, nested }),
    (error: unknown) => error instanceof StoreError && error.code === "VALUE_TOO_DEEP",
  );
});

test("K8: a row from another installation is invisible, without an error", async () => {
  const { backend, store } = makeStore();
  await backend.put("ci-source:jira:PROJ-9", { cloudId: "other-cloud", id: "jira:PROJ-9" });
  assert.equal(await store.get("ci-source", "jira:PROJ-9"), undefined);

  await store.put("ci-source", "jira:PROJ-3", { cloudId: CLOUD, id: "jira:PROJ-3" });
  const own = await store.get<{ id: string }>("ci-source", "jira:PROJ-3");
  assert.equal(own?.id, "jira:PROJ-3");
});

test("K8: writing a value with another cloudId throws", async () => {
  const { store } = makeStore();
  await assert.rejects(
    () => store.put("ci-source", "jira:PROJ-4", { cloudId: "other-cloud" }),
    (error: unknown) => error instanceof StoreError && error.code === "CLOUD_ID_MISMATCH",
  );
});

test("store needs a cloudId", () => {
  assert.throws(
    () => createEntityStore({ backend: createFakeStorage(), cloudId: "", clock: fixedClock(NOW) }),
    (error: unknown) => error instanceof StoreError && error.code === "CLOUD_ID_MISSING",
  );
});

test("putIfAbsent writes once and reports the duplicate", async () => {
  const { backend, store } = makeStore();
  const value = { cloudId: CLOUD, id: "jira:PROJ-5" };
  assert.equal(await store.putIfAbsent("ci-source", "jira:PROJ-5", value), true);
  assert.equal(await store.putIfAbsent("ci-source", "jira:PROJ-5", value), false);
  assert.equal(backend.writes, 1);
});

test("audit rows are append-only", async () => {
  const { backend, store } = makeStore();
  const clock = fixedClock(NOW);
  const ids = sequentialIds();
  const record = buildAuditRecord(
    { cloudId: CLOUD, actor: "user", action: "gap.evaluate", targetId: "PROJ-42" },
    clock,
    ids,
  );
  await appendAudit(store, record);
  await assert.rejects(() => appendAudit(store, record), /audit id already exists/);
  assert.equal(backend.rows.size, 1);
  assert.equal(record.at, NOW);
  assert.equal(record.actor, "user");
});

test("a backend failure surfaces, never a silent success", async () => {
  const store = createEntityStore({
    backend: {
      async get() {
        throw new Error("storage down");
      },
      async put() {
        throw new Error("storage down");
      },
      async delete() {
        throw new Error("storage down");
      },
      async list() {
        throw new Error("storage down");
      },
    },
    cloudId: CLOUD,
    clock: fixedClock(NOW),
  });
  await assert.rejects(() => store.get("ci-source", "jira:PROJ-7"), /storage down/);
  await assert.rejects(
    () => store.put("ci-source", "jira:PROJ-7", { cloudId: CLOUD }),
    /storage down/,
  );
});

test("audit records are rejected without a cloudId", () => {
  assert.throws(
    () =>
      buildAuditRecord(
        { cloudId: "", actor: "app", action: "sweep", targetId: "page:1" },
        fixedClock(NOW),
        sequentialIds(),
      ),
    /cloudId/,
  );
});

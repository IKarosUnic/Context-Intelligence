/**
 * `@forge/kvs` adapter tests with a fake client.
 * Proves the adapter's call shape, not the platform's behaviour.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createKvsBackend, type KvsClient, type KvsQuery } from "../src/adapters/kvsBackend.ts";

interface BeginsWith {
  kind: "beginsWith";
  value: string;
}

function createFakeClient(rows: Map<string, unknown>) {
  const calls: string[] = [];

  const client: KvsClient = {
    async get(key) {
      calls.push(`get:${key}`);
      return rows.get(key);
    },
    async set(key, value) {
      calls.push(`set:${key}`);
      rows.set(key, value);
    },
    async delete(key) {
      calls.push(`delete:${key}`);
      rows.delete(key);
    },
    query() {
      let prefix = "";
      let limit = 100;
      const builder: KvsQuery = {
        where(property, condition) {
          calls.push(`where:${property}`);
          prefix = (condition as BeginsWith).value;
          return builder;
        },
        limit(value) {
          calls.push(`limit:${value}`);
          limit = value;
          return builder;
        },
        async getMany<T>() {
          const results = [...rows.entries()]
            .filter(([key]) => key.startsWith(prefix))
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .slice(0, limit)
            .map(([key, value]) => ({ key, value: value as T }));
          return { results };
        },
      };
      return builder;
    },
  };

  return { client, calls };
}

const beginsWith = (value: string): BeginsWith => ({ kind: "beginsWith", value });

test("get, set and delete pass through to the client", async () => {
  const rows = new Map<string, unknown>();
  const { client, calls } = createFakeClient(rows);
  const backend = createKvsBackend({ client, beginsWith });

  await backend.put("ci-source:jira:PROJ-42", { cloudId: "c1" });
  assert.deepEqual(await backend.get("ci-source:jira:PROJ-42"), { cloudId: "c1" });
  await backend.delete("ci-source:jira:PROJ-42");
  assert.equal(await backend.get("ci-source:jira:PROJ-42"), undefined);
  assert.deepEqual(calls, [
    "set:ci-source:jira:PROJ-42",
    "get:ci-source:jira:PROJ-42",
    "delete:ci-source:jira:PROJ-42",
    "get:ci-source:jira:PROJ-42",
  ]);
});

test("list uses a key prefix query and key order", async () => {
  const rows = new Map<string, unknown>([
    ["ci-gap:gap:jira:PROJ-42:a", { cloudId: "c1", id: "a" }],
    ["ci-gap:gap:jira:PROJ-42:b", { cloudId: "c1", id: "b" }],
    ["ci-gap:gap:jira:PROJ-43:c", { cloudId: "c1", id: "c" }],
  ]);
  const { client, calls } = createFakeClient(rows);
  const backend = createKvsBackend({ client, beginsWith });

  const listed = await backend.list("ci-gap:gap:jira:PROJ-42", 10);
  assert.deepEqual(
    listed.rows.map((row) => row.key),
    ["ci-gap:gap:jira:PROJ-42:a", "ci-gap:gap:jira:PROJ-42:b"],
  );
  assert.equal(listed.truncated, false, "fewer rows than the limit means a complete list");
  assert.deepEqual(calls, ["where:key", "limit:10"]);
});

test("list limits are capped by the adapter", async () => {
  const rows = new Map<string, unknown>(
    Array.from({ length: 5 }, (_, index) => [`ci-edge:e${index}`, { cloudId: "c1" }]),
  );
  const { client } = createFakeClient(rows);
  const backend = createKvsBackend({ client, beginsWith, maxList: 2 });

  const listed = await backend.list("ci-edge:", 50);
  assert.equal(listed.rows.length, 2);
  assert.equal(listed.truncated, true);
});

test("a list limit below 1 is raised to 1", async () => {
  const rows = new Map<string, unknown>([["ci-edge:a", { cloudId: "c1" }]]);
  const { client } = createFakeClient(rows);
  const backend = createKvsBackend({ client, beginsWith });

  const listed = await backend.list("ci-edge:", 0);
  assert.equal(listed.rows.length, 1);
});

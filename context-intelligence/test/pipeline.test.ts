/**
 * Trigger pipeline tests (step 2.6, parts A, C and E).
 * Fake storage, fixture payloads, injected reads. No HTTP, no Forge runtime.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createEntityStore } from "../src/adapters/store.ts";
import { createRepositories } from "../src/adapters/repositories.ts";
import { processEvent, type PipelineDeps } from "../src/adapters/eventPipeline.ts";
import { fixedClock } from "../src/core/hooks.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";
import type { SourceRecord } from "../src/core/types.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const CLOUD = "11111111-2222-4333-8444-555555555555";
const NOW = "2026-12-10T09:00:00.000Z";

const jiraEvent = (key: string, eventType = "avi:jira:updated:issue") => ({
  eventType,
  cloudId: CLOUD,
  issue: { id: "10001", key },
});

const pageEvent = (eventType = "avi:confluence:updated:page", version = 4) => ({
  eventType,
  cloudId: CLOUD,
  // Documented payload: `content.id`, not `page.id`.
  content: { id: "12345", type: "page", version: { number: version } },
});

/** PROJ-44 depends on PROJ-42. */
const dependentIssue = {
  key: "PROJ-44",
  self: "https://team.atlassian.net/rest/api/3/issue/10044",
  fields: {
    summary: "Release checklist",
    description: null,
    status: { statusCategory: { key: "indeterminate" } },
    assignee: { accountId: "acct-anna" },
    issuetype: { name: "Task" },
    labels: [],
    updated: "2026-12-02T08:00:00.000Z",
    issuelinks: [
      {
        type: { name: "Depends on" },
        outwardIssue: {
          key: "PROJ-42",
          fields: { status: { statusCategory: { key: "indeterminate" } }, updated: "2026-12-02T08:11:00.000Z" },
        },
      },
    ],
  },
};

function setup(overrides: Partial<PipelineDeps> = {}) {
  const backend = createFakeStorage();
  const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
  const repos = createRepositories(store);
  const deps: PipelineDeps = {
    cloudId: CLOUD,
    store,
    repos,
    siteUrl: "https://team.atlassian.net",
    now: NOW,
    readIssue: async (key) => ({
      outcome: "ok",
      body: key === "PROJ-44" ? dependentIssue : readJson("jira-issue-basic.json"),
    }),
    readPage: async () => ({ outcome: "ok", body: readJson("page-v4.json") }),
    ...overrides,
  };
  return { backend, store, repos, deps };
}

const rowKeys = (backend: ReturnType<typeof createFakeStorage>, prefix: string): string[] =>
  [...backend.rows.keys()].filter((key) => key.startsWith(prefix)).sort();

test("a Jira event ingests the issue, builds edges and writes one signal", async () => {
  const { backend, deps, repos } = setup();
  const result = await processEvent(jiraEvent("PROJ-42"), deps);

  assert.equal(result.status, "processed");
  assert.equal(result.reason, null);
  assert.ok(result.signalId);

  const issue = await repos.sources.get("jira:PROJ-42");
  assert.ok(issue);
  assert.equal(issue.title, null, "an app read stores no text");
  assert.equal(issue.excerpt, null);
  assert.equal(issue.textOwnerAccountId, null);

  assert.equal(rowKeys(backend, "ci-edge:doc:12345#documentsWorkItem#work:PROJ-42").length, 1);
  const signal = await repos.signals.get(result.signalId!);
  assert.equal(signal?.status, "processed");
  assert.equal(signal?.attempts, 1);
  assert.match(signal?.idempotencyKey ?? "", /^jira:PROJ-42:[0-9a-f]{64}$/);
  assert.equal(rowKeys(backend, "ci-audit:").length, 1);
});

test("a page event propagates to the linked issue and stores an impact report", async () => {
  const { deps, repos } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);

  const result = await processEvent(pageEvent(), deps);
  assert.equal(result.status, "processed");
  assert.equal(result.gapsCreated, 1);
  assert.equal(result.impactId, `imp:${result.signalId}`);

  const report = await repos.impacts.get(result.impactId!);
  assert.ok(report);
  // PROJ-43 is blocked by PROJ-42, so the change can reach it.
  assert.deepEqual(report.affectedWorkItemIds.sort(), ["PROJ-42", "PROJ-43"]);
  assert.equal(report.triggerTitle, null);
  assert.equal(report.status, "complete");
  assert.equal(report.currentHash.length, 64);
  assert.equal(report.lastCheckedAt, NOW);

  const gaps = await repos.gaps.listByWorkItem("jira:PROJ-42");
  assert.equal(gaps.filter((gap) => gap.ruleId === "outdatedDocument").length, 1);
});

test("the same content delivered twice is a no-op", async () => {
  const { deps, repos, backend } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);

  const first = await processEvent(pageEvent(), deps);
  const second = await processEvent(pageEvent(), deps);

  assert.equal(first.status, "processed");
  assert.equal(second.status, "duplicate");
  assert.equal(second.signalId, first.signalId);
  assert.equal(rowKeys(backend, "ci-signal:").length, 2);
  assert.equal((await repos.gaps.listByWorkItem("jira:PROJ-42")).length, 1);
});

test("a delayed copy of the event does not trust the payload version", async () => {
  const { deps } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);

  const first = await processEvent(pageEvent("avi:confluence:updated:page", 4), deps);
  const delayed = await processEvent(pageEvent("avi:confluence:updated:page", 2), deps);

  assert.equal(first.status, "processed");
  // The app re-read the page, so both events describe the same content.
  assert.equal(delayed.status, "duplicate");
});

test("two concurrent deliveries of one event produce one signal", async () => {
  const { deps, backend } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);

  const before = rowKeys(backend, "ci-impact:").length;
  const results = await Promise.all([processEvent(pageEvent(), deps), processEvent(pageEvent(), deps)]);
  const statuses = results.map((result) => result.status).sort();

  assert.deepEqual(statuses, ["duplicate", "processed"]);
  // One new report for the one processed event, none for the duplicate.
  assert.equal(rowKeys(backend, "ci-impact:").length - before, 1);
});

test("a forbidden source is a coded failure, retried until the dead-letter cap", async () => {
  const { deps, repos } = setup({
    readPage: async () => ({ outcome: "forbidden" }),
  });
  await processEvent(jiraEvent("PROJ-42"), deps);

  const first = await processEvent(pageEvent(), deps);
  assert.equal(first.status, "failed");
  assert.equal(first.reason, "READ_FORBIDDEN");
  assert.equal(first.attempts, 1);
  assert.equal(await repos.impacts.get(`imp:${first.signalId!}`), null);
  assert.equal((await repos.signals.get(first.signalId!))?.status, "pending");

  await processEvent(pageEvent(), deps);
  const third = await processEvent(pageEvent(), deps);
  assert.equal(third.attempts, 3);
  assert.equal((await repos.signals.get(first.signalId!))?.status, "failedDeadLetter");
});

test("a nonexistent page is not a broken-link fact at trigger time", async () => {
  const { deps, repos } = setup({
    readPage: async () => ({ outcome: "notFound" }),
  });
  await processEvent(jiraEvent("PROJ-42"), deps);
  const result = await processEvent(pageEvent(), deps);
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "READ_NOT_FOUND");
  assert.equal(await repos.impacts.get(`imp:${result.signalId!}`), null);
});

test("an event from another installation writes nothing", async () => {
  const { deps, backend } = setup();
  const result = await processEvent(
    { ...pageEvent(), cloudId: "99999999-8888-4777-8666-555555555555" },
    deps,
  );
  assert.equal(result.status, "rejected");
  assert.equal(result.reason, "TENANT_MISMATCH");
  assert.equal(backend.rows.size, 0);
});

test("an unknown event type writes nothing", async () => {
  const { deps, backend } = setup();
  const result = await processEvent({ ...pageEvent(), eventType: "avi:jira:sprint:started" }, deps);
  assert.equal(result.status, "rejected");
  assert.equal(result.reason, "UNSUPPORTED_EVENT");
  assert.equal(backend.rows.size, 0);
});

test("a Confluence page delete event is no longer accepted and writes nothing", async () => {
  const { deps, backend, repos } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);
  const before = backend.rows.size;

  const result = await processEvent(pageEvent("avi:confluence:deleted:page"), deps);
  assert.equal(result.status, "rejected");
  assert.equal(result.reason, "UNSUPPORTED_EVENT");
  assert.equal(backend.rows.size, before, "no row is written for the removed event");
  assert.equal((await repos.sources.get("page:12345")), null);
});

test("a deleted issue closes its document gap and keeps every row", async () => {
  const { deps, repos, backend } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);
  const created = await processEvent(pageEvent(), deps);
  assert.equal(created.gapsCreated, 1);

  const deleted = await processEvent(jiraEvent("PROJ-42", "avi:jira:deleted:issue"), deps);
  assert.equal(deleted.status, "processed");
  assert.equal(deleted.gapsResolved, 1);

  // The row stays, is marked deleted, and holds no text.
  const issue = await repos.sources.get("jira:PROJ-42");
  assert.ok(issue);
  assert.equal(issue.deleted, true);
  assert.equal(issue.title, null);
  assert.equal(issue.excerpt, null);

  const gaps = await repos.gaps.listByWorkItem("jira:PROJ-42");
  assert.equal(gaps.length, 1, "the gap row is kept, not removed");
  assert.ok(gaps[0]?.resolvedAt);

  // No deleted content is exposed by the impact report.
  const report = await repos.impacts.get(deleted.impactId!);
  assert.equal(report?.triggerTitle, null);

  // Audit history stays: one row per processed event.
  assert.equal(rowKeys(backend, "ci-audit:").length, 3);
  assert.equal(rowKeys(backend, "ci-signal:").length, 3);

  // The linked page is untouched by the issue deletion.
  assert.equal((await repos.sources.get("page:12345"))?.deleted, false);
});

test("multiple dependent issues are all affected by one page change", async () => {
  const { deps, repos } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);
  await processEvent(jiraEvent("PROJ-44"), deps);

  const result = await processEvent(pageEvent(), deps);
  assert.equal(result.status, "processed");
  assert.equal(result.gapsCreated, 2);

  const report = await repos.impacts.get(result.impactId!);
  assert.deepEqual(report?.affectedWorkItemIds.sort(), ["PROJ-42", "PROJ-43", "PROJ-44"]);
  assert.equal((await repos.gaps.listByWorkItem("jira:PROJ-44")).length, 1);
});

test("an issue edit after the page resolves the document gap", async () => {
  const { deps, repos } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);
  await processEvent(pageEvent(), deps);
  assert.equal((await repos.gaps.listByWorkItem("jira:PROJ-42")).length, 1);

  // An edit changes the content hash and moves the issue past the page.
  const editedIssue = readJson("jira-issue-basic.json") as { key: string; fields: Record<string, unknown> };
  const newer = {
    ...editedIssue,
    fields: {
      ...editedIssue.fields,
      summary: "Checkout fails for saved cards (revised)",
      updated: "2026-12-11T00:00:00.000Z",
    },
  };

  const second = await processEvent(jiraEvent("PROJ-42"), {
    ...deps,
    readIssue: async () => ({ outcome: "ok", body: newer }),
  });
  assert.equal(second.status, "processed");
  const gaps = await repos.gaps.listByWorkItem("jira:PROJ-42");
  assert.equal(gaps.filter((gap) => gap.resolvedAt === undefined).length, 0);
});

test("a read that throws is a coded failure, never a success", async () => {
  const { deps, repos } = setup({
    readIssue: async () => {
      throw new Error("network down");
    },
  });
  const result = await processEvent(jiraEvent("PROJ-42"), deps);
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "INTERNAL");
  assert.equal((await repos.signals.get(result.signalId!))?.status, "pending");
});

test("a storage failure is coded, and no impact is written", async () => {
  const { deps } = setup();
  const failing: PipelineDeps = {
    ...deps,
    repos: {
      ...deps.repos,
      impacts: {
        ...deps.repos.impacts,
        async saveOnce() {
          throw new Error("storage down");
        },
      },
    },
  };
  await processEvent(jiraEvent("PROJ-42"), deps);
  const result = await processEvent(pageEvent(), failing);
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "INTERNAL");
});

test("no stored source row carries text from a trigger", async () => {
  const { deps, backend } = setup();
  await processEvent(jiraEvent("PROJ-42"), deps);
  await processEvent(pageEvent(), deps);

  for (const [key, value] of backend.rows) {
    if (!key.startsWith("ci-source:")) {
      continue;
    }
    const record = value as SourceRecord;
    assert.equal(record.title, null, key);
    assert.equal(record.excerpt, null, key);
  }
});

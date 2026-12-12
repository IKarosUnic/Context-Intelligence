/**
 * L5 end-to-end pipeline test.
 *
 * One story, in order, over fake storage and fixtures: ingest three linked
 * issues, read a spec page, fail a KVS write, let the scheduled sweep retry
 * from the dead-letter queue, diff the changed requirement section, propagate
 * across hops, check temporal drift, build four profile briefs, and query as
 * Rovo/MCP twice: once as an allowed user, once as a revoked one.
 *
 * No HTTP, no Forge runtime, no wall clock.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createEntityStore,
  StoreError,
  type BackendListResult,
  type StorageBackend,
} from "../src/adapters/store.ts";
import { createRepositories } from "../src/adapters/repositories.ts";
import { createDlq } from "../src/adapters/dlq.ts";
import { processEvent, type PipelineDeps } from "../src/adapters/eventPipeline.ts";
import { reprocessEventFor, runScheduledSweep } from "../src/adapters/scheduledTrigger.ts";
import { fixedClock } from "../src/core/hooks.ts";
import { assessFrom } from "../src/core/rules.ts";
import { detectTemporalDrift } from "../src/rovo/actions.ts";
import { createRovoToolkit } from "../src/rovo/mcp.ts";
import { DeterministicBriefSynthesizer } from "../src/intelligence/adapter.ts";
import type { HumanProfile } from "../src/core/humanContext.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const readJson = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

const CLOUD = "11111111-2222-4333-8444-555555555555";
const NOW = "2026-12-10T09:00:00.000Z";
/** The first retry is due after `NOW`: the sweep runs later. */
const SWEEP_AT = "2026-12-11T12:00:00.000Z";

const PAGE_TEXT_V4 = "The retry MUST show an error after two failures.";
const PAGE_TEXT_V5 = "The retry MUST show an error after three failures.";

function pagePayload(version: number, requirementText: string) {
  return {
    id: "12345",
    status: "current",
    title: "Payments spec",
    spaceId: "98305",
    version: {
      number: version,
      createdAt: version === 5 ? "2026-12-10T08:00:00.000Z" : "2026-12-09T10:04:00.000Z",
    },
    body: {
      storage: {
        representation: "storage",
        value: `<h2>Acceptance criteria</h2><p>${requirementText}</p>`,
      },
    },
    _links: { webui: "/wiki/spaces/PAY/pages/12345/Payments+spec" },
  };
}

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

const issue43 = {
  id: "10043",
  key: "PROJ-43",
  self: "https://team.atlassian.net/rest/api/3/issue/10043",
  fields: {
    summary: "Deploy gate",
    description: null,
    status: { name: "To Do", statusCategory: { key: "new" } },
    assignee: { accountId: "acct-bruno" },
    issuetype: { name: "Task" },
    labels: [],
    updated: "2026-12-01T09:00:00.000Z",
    issuelinks: [],
  },
};

/** The base fixture plus the status-change time temporal drift needs. */
function issue42() {
  const base = readJson("jira-issue-basic.json") as {
    fields: Record<string, unknown>;
  } & Record<string, unknown>;
  return {
    ...base,
    fields: {
      ...base.fields,
      statuscategorychangedate: "2026-12-04T08:00:00.000Z",
    },
  };
}

/**
 * Fake storage that rejects one armed write to one exact key, as a KVS
 * throttling the row would. Reads and later writes keep working.
 */
function createFlakyStorage() {
  const base = createFakeStorage();
  let rejectKey: string | null = null;
  const backend: StorageBackend & {
    readonly rows: Map<string, unknown>;
    failNextWrite(key: string): void;
  } = {
    failNextWrite(key: string) {
      rejectKey = key;
    },
    rows: base.rows,
    async get(key: string): Promise<unknown> {
      return base.get(key);
    },
    async put(key: string, value: unknown): Promise<void> {
      if (rejectKey !== null && key === rejectKey) {
        rejectKey = null;
        throw new StoreError("VALUE_TOO_LARGE", "KV rejected the row");
      }
      await base.put(key, value);
    },
    async putIfAbsent(key: string, value: unknown): Promise<boolean> {
      return base.putIfAbsent(key, value);
    },
    async delete(key: string): Promise<void> {
      await base.delete(key);
    },
    async list(prefix: string, limit: number): Promise<BackendListResult> {
      return base.list(prefix, limit);
    },
  };
  return backend;
}

function setup() {
  const backend = createFlakyStorage();
  const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
  const repos = createRepositories(store);
  const dlq = createDlq({ store, random: () => 0 });
  let pageVersion = 4;
  const deps: PipelineDeps = {
    cloudId: CLOUD,
    store,
    repos,
    siteUrl: "https://team.atlassian.net",
    now: NOW,
    dlq,
    readIssue: async (key) => {
      if (key === "PROJ-42") return { outcome: "ok", body: issue42() };
      if (key === "PROJ-43") return { outcome: "ok", body: issue43 };
      return { outcome: "ok", body: dependentIssue };
    },
    readPage: async () => ({
      outcome: "ok",
      body: pageVersion === 4 ? pagePayload(4, PAGE_TEXT_V4) : pagePayload(5, PAGE_TEXT_V5),
    }),
  };
  return {
    backend,
    store,
    repos,
    dlq,
    deps,
    setPageVersion(version: number) {
      pageVersion = version;
    },
  };
}

const jiraEvent = (key: string) => ({
  eventType: "avi:jira:updated:issue",
  cloudId: CLOUD,
  issue: { id: `100${key.slice(-2)}`, key },
});

const pageEvent = (version: number) => ({
  eventType: "avi:confluence:updated:page",
  cloudId: CLOUD,
  content: { id: "12345", type: "page", version: { number: version } },
});

const rowKeys = (backend: { rows: Map<string, unknown> }, prefix: string): string[] =>
  [...backend.rows.keys()].filter((key) => key.startsWith(prefix)).sort();

test("ingest, KVS failure, DLQ sweep, section diff, drift, briefs and Rovo in one run", async () => {
  const { backend, repos, deps, setPageVersion } = setup();

  // 1. Ingest three linked issues: 42 blocks 43, 44 depends on 42.
  for (const key of ["PROJ-42", "PROJ-43", "PROJ-44"]) {
    const result = await processEvent(jiraEvent(key), deps);
    assert.equal(result.status, "processed", `${key} ${JSON.stringify(result)}`);
  }

  // 2. First page read stores the section tree and produces no section gap.
  const v4 = await processEvent(pageEvent(4), deps);
  assert.equal(v4.status, "processed");
  assert.equal(v4.gapsCreated, 3, "one stale-document gap per stored work item");
  assert.equal(rowKeys(backend, "ci-section:").length, 1);

  // 3. The page changes. The KVS rejects the source write, so the event fails
  //    and lands in the DLQ before any section gap is written.
  setPageVersion(5);
  backend.failNextWrite("ci-source:page:12345");
  const failed = await processEvent(pageEvent(5), deps);
  assert.equal(failed.status, "failed");
  assert.equal(failed.reason, "STORAGE_UNAVAILABLE");
  assert.equal(failed.impactId, null);

  const queued = await repos.signals.get(failed.signalId!);
  assert.equal(queued?.status, "pending");

  const pending = await (deps.dlq ?? createDlq({ store: deps.store })).listDue(SWEEP_AT);
  assert.equal(pending.rows.length, 1, "the failed page event is queued once");
  assert.equal(pending.rows[0]?.sourceId, "12345");
  assert.equal(pending.rows[0]?.eventType, "avi:confluence:updated:page");

  const sectionsBefore = await repos.sections.get("page:12345");
  const impactsBefore = rowKeys(backend, "ci-impact:").length;
  const auditsBefore = rowKeys(backend, "ci-audit:").length;
  assert.equal(sectionsBefore?.contentHash.length, 64);

  // 4. The sweep retries the event from the queue. The same content signal is
  //    resumed, not duplicated.
  const sweep = await runScheduledSweep({
    store: deps.store,
    repos,
    now: SWEEP_AT,
    retention: false,
    dlq: deps.dlq!,
    reprocess: async (entry) =>
      (await processEvent(reprocessEventFor(entry, CLOUD), { ...deps, now: SWEEP_AT })).status ===
      "processed",
  });
  assert.equal(sweep.dlq?.retried, 1);
  assert.equal(sweep.dlq?.resolved, 1);
  assert.equal(sweep.dlq?.failed, 0);

  assert.equal(rowKeys(backend, "ci-impact:").length, impactsBefore + 1);
  assert.equal(rowKeys(backend, "ci-audit:").length, auditsBefore + 1, "one audit row for the retry");

  // 5. Multi-hop propagation: the page reaches every linked work item.
  const v5Impacts = (await deps.store.list<Record<string, unknown>>("ci-impact", "")).map(
    (row) => row as unknown as import("../src/core/types.ts").ImpactReport,
  );
  const v5Report = v5Impacts.find((report) => report.triggerSourceId === "page:12345" && report.previousHash !== null);
  assert.ok(v5Report);
  assert.deepEqual([...v5Report.affectedWorkItemIds].sort(), ["PROJ-42", "PROJ-43", "PROJ-44"]);
  assert.equal(v5Report.triggerTitle, null);
  assert.equal(v5Report.status, "complete");
  assert.equal(v5Report.gapsCreated, 3, "one requirement-change gap per reached work item");

  // 6. The structural diff cites exact blocks, and the rows are not duplicated.
  for (const workItemId of ["jira:PROJ-42", "jira:PROJ-43", "jira:PROJ-44"]) {
    const gaps = await repos.gaps.listByWorkItem(workItemId);
    const requirementGaps = gaps.filter((gap) => gap.ruleId === "requirementChange");
    assert.equal(requirementGaps.length, 1, `${workItemId} ${JSON.stringify(requirementGaps.map((gap) => gap.evidenceIds))}`);
    const evidence = requirementGaps[0]!.evidenceIds.filter((id) => id.startsWith("page:12345#"));
    assert.equal(evidence.length, 2, workItemId, "one removed block and one added block");
    for (const id of evidence) {
      assert.match(id, /^page:12345#[0-9a-f]{16}$/);
    }
    assert.equal(gaps.filter((gap) => gap.ruleId === "outdatedDocument").length, 1);
  }

  const sectionsAfter = await repos.sections.get("page:12345");
  assert.notEqual(sectionsAfter?.contentHash, sectionsBefore?.contentHash);

  // 7. A replay and an out-of-order older copy do no work at all.
  const impactCount = rowKeys(backend, "ci-impact:").length;
  const auditCount = rowKeys(backend, "ci-audit:").length;
  const gapCount = rowKeys(backend, "ci-gap:").length;
  const replay = await processEvent(pageEvent(5), deps);
  const delayed = await processEvent(pageEvent(2), deps);
  assert.equal(replay.status, "duplicate");
  assert.equal(delayed.status, "duplicate");
  assert.equal(rowKeys(backend, "ci-impact:").length, impactCount);
  assert.equal(rowKeys(backend, "ci-audit:").length, auditCount);
  assert.equal(rowKeys(backend, "ci-gap:").length, gapCount);

  const secondSweep = await runScheduledSweep({
    store: deps.store,
    repos,
    now: SWEEP_AT,
    retention: false,
    dlq: deps.dlq!,
    reprocess: async () => {
      throw new Error("nothing is due");
    },
  });
  assert.equal(secondSweep.dlq?.retried, 0);

  // 8. Temporal drift: work started before the page changed.
  const issueRecord = await repos.sources.get("jira:PROJ-42");
  const pageRecord = await repos.sources.get("page:12345");
  assert.ok(issueRecord);
  assert.ok(pageRecord);
  const drift = detectTemporalDrift({
    issue: issueRecord!,
    documents: [pageRecord!],
    detectedAt: NOW,
  });
  assert.equal(drift.facts.length, 1);
  assert.deepEqual(drift.facts[0]?.evidenceIds, ["jira:PROJ-42", "page:12345"]);
  assert.equal(drift.gaps[0]?.ruleId, "temporalDrift");

  // 9. Four profile briefs, none of which moves the readiness score.
  const gaps = await repos.gaps.listByWorkItem("jira:PROJ-42");
  const verified = new Set(gaps.flatMap((gap) => gap.evidenceIds));
  const coverage = {
    issueRead: 1,
    pagesWithContent: 1,
    pagesEmpty: 0,
    pagesBodyUnavailable: 0,
    pagesNotFound: 0,
    pagesForbidden: 0,
    pagesUnreadable: 0,
    pagesNotChecked: 0,
    linksTruncated: false,
    pagesTruncated: false,
    truncated: false,
  };
  const assess = () =>
    assessFrom({
      workItemId: "jira:PROJ-42",
      cloudId: CLOUD,
      gaps,
      coverage,
      computedAt: NOW,
    });
  const readinessBefore = assess();

  const roles: Array<HumanProfile["activeRole"]> = ["developer", "qa", "tech-lead", "pm"];
  const briefs = roles.map((role) =>
    DeterministicBriefSynthesizer.synthesize({
      gaps,
      verifiedEvidenceIds: verified,
      profile: {
        cloudId: CLOUD,
        accountId: "acct-a",
        enabled: true,
        activeRole: role,
        familiarity: "working",
        density: "brief-first",
        updatedAt: NOW,
      },
      sections: gaps
        .filter((gap) => gap.ruleId === "requirementChange")
        .map((gap) => ({
          sectionId: "sec:requirement",
          headingPath: ["Acceptance criteria"],
          changeKind: "requirementChanged" as const,
          evidence: gap.evidenceIds
            .filter((id) => id.startsWith("page:12345#"))
            .map((id) => ({ sourceId: "page:12345", blockHash: id.slice("page:12345#".length) })),
        })),
    }),
  );

  assert.deepEqual(assess(), readinessBefore, "briefs never change readiness");
  for (const [index, brief] of briefs.entries()) {
    assert.equal(brief.readinessUnchanged, true);
    assert.equal(brief.profileApplied, true);
    assert.match(brief.title, new RegExp(roles[index]!));
    assert.ok(brief.bullets.length > 0, roles[index]);
    assert.ok(brief.evidenceIds.every((id) => verified.has(id)), "no unverified evidence");
    assert.doesNotMatch(JSON.stringify(brief), /\d{1,3}%|score/i, "no score is presented as a fact");
  }
  assert.equal(new Set(briefs.map((brief) => brief.title)).size, 4);

  // 10. Rovo/MCP: user A reads, revoked user B gets a coded refusal and no data.
  const toolkit = createRovoToolkit({
    asUserCheck: async (context) => context.accountId === "acct-a",
    allowedCloudId: CLOUD,
  });
  const briefPayload = {
    gaps,
    verifiedEvidenceIds: [...verified],
    sections: gaps
      .filter((gap) => gap.ruleId === "requirementChange")
      .map((gap) => ({
        sectionId: "sec:requirement",
        headingPath: ["Acceptance criteria"],
        changeKind: "requirementChanged",
        evidence: gap.evidenceIds
          .filter((id) => id.startsWith("page:12345#"))
          .map((id) => ({ sourceId: "page:12345", blockHash: id.slice("page:12345#".length) })),
      })),
  };

  const asA = await toolkit.invoke("get-issue-context-brief", briefPayload, {
    cloudId: CLOUD,
    accountId: "acct-a",
  });
  assert.equal(asA.ok, true);
  if (asA.ok) {
    assert.equal(asA.invocation.readOnly, true);
    assert.equal(asA.invocation.asUser, true);
    const brief = asA.invocation.result as { evidenceIds: string[] };
    assert.ok(brief.evidenceIds.length > 0);
    assert.ok(brief.evidenceIds.every((id) => verified.has(id)));
  }

  const asB = await toolkit.invoke("get-issue-context-brief", briefPayload, {
    cloudId: CLOUD,
    accountId: "acct-b",
  });
  assert.equal(asB.ok, false);
  if (!asB.ok) {
    assert.equal(asB.reason, "AS_USER_REQUIRED");
  }
  const leaked = JSON.stringify(asB);
  assert.doesNotMatch(leaked, /PROJ-42/);
  assert.doesNotMatch(leaked, /page:12345/);
  assert.doesNotMatch(leaked, /Payments spec/);
  assert.doesNotMatch(leaked, /[0-9a-f]{16}/);

  // No stored row holds page text: the trigger and the briefs see ids only.
  for (const [key, value] of backend.rows) {
    if (!key.startsWith("ci-source:")) continue;
    const record = value as { title: string | null; excerpt: string | null };
    assert.equal(record.title, null, key);
    assert.equal(record.excerpt, null, key);
  }
});

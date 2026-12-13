/**
 * L8: deterministic discovery, normative contradictions and approved writes.
 *
 * These tests use the real section parser, so block hashes are the ones the
 * app would cite. No network call is made.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sectionsFromXhtml } from "../src/core/adfDiff.ts";
import {
  discover,
  discoveryDocumentFrom,
  entitiesOf,
  tokenize,
} from "../src/core/discovery.ts";
import {
  claimFrom,
  contradictionsBetween,
  findContradictions,
  subjectOf,
} from "../src/core/contradictions.ts";
import { operationKeyFor, planRemediation } from "../src/rovo/remediation.ts";
import { handleRovoAction } from "../src/events/rovoAction.ts";
import { createEntityStore } from "../src/adapters/store.ts";
import { createRepositories } from "../src/adapters/repositories.ts";
import { loadDiscovery } from "../src/adapters/discoveryContext.ts";
import { fixedClock } from "../src/core/hooks.ts";
import { ingestConfluencePage } from "../src/core/ingest.ts";
import type { HydratedIssueContext } from "../src/core/hydration.ts";
import type { SourceRecord } from "../src/core/types.ts";
import { createFakeStorage } from "./support/fakeStorage.ts";

const CLOUD = "f447173c-f4b0-4e64-91ab-000a44fafb18";

function page(sourceId: string, title: string, html: string) {
  return discoveryDocumentFrom(sourceId, "confluencePage", title, sectionsFromXhtml(html));
}

const ISSUE = {
  issueKey: "jira:CI-1",
  title: "Payment API rate limiting",
  text: [
    "The payment gateway must return HTTP 429 when the rate limit is exceeded.",
    "The access token TTL must be 60 minutes and OAuth2 is required.",
  ].join("\n"),
};

const RELEVANT = page(
  "page:900",
  "Gateway integration notes",
  "<h1>Gateway integration</h1><p>The payment gateway returns HTTP 429 for a rate limit. The access token TTL is 60 minutes and OAuth2 is used.</p>",
);

const UNRELATED = page(
  "page:901",
  "Office relocation",
  "<h1>Office</h1><p>The office moves to the third floor in May. Parking badges change.</p>",
);

describe("deterministic discovery", () => {
  it("suggests one unlinked page with the exact blocks that matched", () => {
    const matches = discover(ISSUE, [RELEVANT, UNRELATED]);
    assert.equal(matches.length, 1);
    const match = matches[0]!;
    assert.equal(match.sourceId, "page:900");
    assert.equal(match.evidenceClass, "suggested_discovery");
    assert.ok(match.score >= 0.35);
    assert.ok(match.matchedTerms.length >= 2);
    assert.ok(match.matchedTerms.includes("gateway"));
    assert.ok(match.evidence.length > 0);
    for (const item of match.evidence) {
      assert.equal(item.sourceId, "page:900");
      assert.match(item.blockHash, /^[0-9a-f]{16}$/);
    }
    // A lead cites blocks, never another source.
    assert.ok(match.evidence.every((item) => item.sourceId === "page:900"));
  });

  it("says nothing when the candidate shares no technical term", () => {
    assert.deepEqual(discover(ISSUE, [UNRELATED]), []);
  });

  it("only ever scores the candidates it was given", () => {
    // The caller passes pages the user read asUser. The engine has no other
    // source of candidates, so a forbidden page cannot appear.
    const matches = discover(ISSUE, [RELEVANT]);
    assert.deepEqual(
      matches.map((match) => match.sourceId),
      ["page:900"],
    );
  });

  it("never suggests a source the caller excluded", () => {
    const matches = discover(ISSUE, [RELEVANT], {
      excludeSourceIds: new Set(["page:900"]),
    });
    assert.deepEqual(matches, []);
  });

  it("keeps tokenisation and entity extraction stable", () => {
    for (const term of ["oauth2", "token", "http", "429"]) {
      assert.ok(tokenize("The OAuth2 token must return HTTP 429").includes(term), term);
    }
    for (const entity of ["oauth2", "429", "ci-1"]) {
      assert.ok(entitiesOf("OAuth2 with HTTP 429 and CI-1").includes(entity), entity);
    }
  });

  it("matches plural prose against a singular query (live CI-4 demo)", () => {
    // CI-4 "OAuth session timeout and token refresh" vs the ADR page
    // "OAuth sessions must persist ...": without stemming, "sessions"
    // never matched "session" and the page scored below the threshold.
    const adr = page(
      "page:4653057",
      "CI Demo - OAuth Session Standard (ADR)",
      "<h2>Session Standard</h2><p>OAuth sessions must persist for 24 hours without re-authentication...</p><h2>Notes</h2><p>This standard applies to all OAuth clients.</p>",
    );
    const query = {
      issueKey: "jira:CI-4",
      title: "Implement OAuth session timeout and token refresh",
      text: "Implement OAuth session timeout and token refresh\nSpecification: Authentication Policy",
    };
    const matches = discover(query, [adr]);
    assert.equal(matches.length, 1);
    assert.equal(matches[0]!.sourceId, "page:4653057");
    assert.ok(matches[0]!.matchedTerms.includes("session"));
    assert.ok(matches[0]!.score >= 0.3);
  });

  it("ranks stronger BM25 matches higher and supports fuzzy matching with block hashes", () => {
    const strong = page(
      "page:bm25-strong",
      "Authentication Policy",
      "<h2>OAuth Session Rotation</h2><p>OAuth session rotation and refresh token TTL policy must enforce strict rotation.</p>",
    );
    const weak = page(
      "page:bm25-weak",
      "General Handbook",
      "<h2>Notes</h2><p>Developers occasionally rotate a local session file during setup.</p>",
    );
    const query = {
      issueKey: "jira:CI-99",
      title: "OAuth session rotation policy",
      text: "Implement OAuth session rotation with refresh token TTL.",
    };
    const ranked = discover(query, [weak, strong]);
    assert.ok(ranked.length >= 1);
    assert.equal(ranked[0]!.sourceId, "page:bm25-strong");
    assert.equal(ranked[0]!.evidenceClass, "suggested_discovery");
    assert.ok(ranked[0]!.evidence.length > 0);
    for (const ev of ranked[0]!.evidence) {
      assert.equal(ev.sourceId, "page:bm25-strong");
      assert.match(ev.blockHash, /^[0-9a-f]{16}$/);
    }

    // Fuzzy query with minor typos ("authentcation", "rotaton") still discovers the page
    const fuzzyQuery = {
      issueKey: "jira:CI-100",
      title: "Authentcation sesson rotaton",
      text: "Update authentcation token polcy.",
    };
    const fuzzyMatches = discover(fuzzyQuery, [strong, UNRELATED], { minScore: 0.2 });
    assert.ok(fuzzyMatches.length >= 1);
    assert.equal(fuzzyMatches[0]!.sourceId, "page:bm25-strong");
    assert.equal(fuzzyMatches[0]!.evidenceClass, "suggested_discovery");
    assert.ok(fuzzyMatches[0]!.evidence.every((ev) => ev.sourceId === "page:bm25-strong"));
  });

  it("isolates 403/404 pages out of MiniSearch index in loadDiscovery", async () => {
    const backend = createFakeStorage();
    const store = createEntityStore({
      backend,
      cloudId: CLOUD,
      clock: fixedClock("2026-12-12T10:00:00.000Z"),
    });
    const repos = createRepositories(store);

    const makePageRecord = (id: string, title: string): SourceRecord => ({
      id,
      cloudId: CLOUD,
      kind: "confluencePage",
      sourceId: id.slice("page:".length),
      url: `https://example.atlassian.net/wiki/pages/${id.slice("page:".length)}`,
      title,
      excerpt: title,
      contentHash: "b".repeat(64),
      snapshotVersion: "1",
      sourceUpdatedAt: "2026-12-12T09:00:00.000Z",
      ingestedAt: "2026-12-12T09:00:00.000Z",
      lastSeenAt: "2026-12-12T09:00:00.000Z",
      bodyState: "present",
      textOwnerAccountId: null,
      statusCategory: null,
      assigneeAccountId: null,
      deleted: false,
      truncated: false,
    });

    await repos.sources.save(makePageRecord("page:501", "Allowed OAuth Spec"));
    await repos.sources.save(makePageRecord("page:502", "SECRET FORBIDDEN PAGE"));
    await repos.sources.save(makePageRecord("page:503", "DELETED MISSING PAGE"));

    const issueDoc = sectionsFromXhtml(
      "<h2>Requirements</h2><p>The OAuth gateway must enforce token TTL rotation and HTTP 429.</p>",
    );
    const hydrated: HydratedIssueContext = {
      issue: {
        id: "jira:CI-42",
        cloudId: CLOUD,
        kind: "jiraIssue",
        sourceId: "CI-42",
        url: "https://example.atlassian.net/browse/CI-42",
        title: "OAuth token TTL rotation",
        excerpt: "OAuth token TTL rotation and HTTP 429",
        contentHash: "a".repeat(64),
        snapshotVersion: null,
        sourceUpdatedAt: "2026-12-12T09:30:00.000Z",
        ingestedAt: "2026-12-12T09:30:00.000Z",
        lastSeenAt: "2026-12-12T09:30:00.000Z",
        bodyState: "present",
        textOwnerAccountId: null,
        statusCategory: "indeterminate",
        assigneeAccountId: null,
        deleted: false,
        truncated: false,
      },
      pages: [],
      issueDocument: issueDoc,
      sectionTrees: [],
      linkedDocuments: [],
      response: {
        issue: {
          key: "CI-42",
          summary: "OAuth token TTL rotation",
          url: "https://example.atlassian.net/browse/CI-42",
          updatedAt: "2026-12-12T09:30:00.000Z",
        },
        assessment: null,
        gaps: [],
        hiddenGapCount: 0,
        suppressedEvidenceCount: 0,
        coverage: {
          issueRead: 1,
          pagesWithContent: 0,
          pagesEmpty: 0,
          pagesBodyUnavailable: 0,
          pagesNotFound: 0,
          pagesForbidden: 0,
          pagesUnreadable: 0,
          pagesNotChecked: 0,
          linksTruncated: false,
          pagesTruncated: false,
          truncated: false,
        },
        identityMode: "asUser",
        checkedAt: "2026-12-12T10:00:00.000Z",
        lastCheckedAt: null,
      },
    };

    const result = await loadDiscovery(
      {
        cloudId: CLOUD,
        issueKey: "CI-42",
        nowIso: "2026-12-12T10:00:00.000Z",
      },
      {
        hydrate: async () => hydrated,
        store,
        readPage: async (pageId) => {
          if (pageId === "501") {
            return {
              status: 200,
              body: {
                _links: { webui: "/wiki/spaces/SEC/pages/501" },
                body: {
                  storage: {
                    value:
                      "<h2>OAuth Spec</h2><p>The OAuth gateway enforces token TTL rotation and returns HTTP 429.</p>",
                  },
                },
              },
            };
          }
          if (pageId === "502") {
            return { status: 403 };
          }
          return { status: 404 };
        },
      },
    );

    assert.equal(result.candidatesChecked, 1);
    assert.equal(result.candidatesSkipped, 2);
    assert.equal(result.discovery.length, 1);
    assert.equal(result.discovery[0]!.sourceId, "page:501");
    assert.equal(result.discovery[0]!.evidenceClass, "suggested_discovery");

    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes("502"), false);
    assert.equal(serialized.includes("SECRET FORBIDDEN PAGE"), false);
    assert.equal(serialized.includes("503"), false);
    assert.equal(serialized.includes("DELETED MISSING PAGE"), false);
  });
});

describe("normative contradictions", () => {
  it("reports a numeric conflict with both verified block ids", () => {
    const a = sectionsFromXhtml("<h1>Token</h1><p>The access token TTL must be 60 minutes.</p>");
    const b = sectionsFromXhtml("<h1>Token</h1><p>The access token TTL must be 15 minutes.</p>");
    const found = contradictionsBetween([
      { sourceId: "page:900", document: a },
      { sourceId: "page:901", document: b },
    ]);
    assert.equal(found.length, 1);
    const hit = found[0]!;
    assert.equal(hit.kind, "quantity");
    assert.equal(hit.evidenceClass, "confirmed");
    assert.equal(hit.sourceA.sourceId, "page:900");
    assert.equal(hit.sourceB.sourceId, "page:901");
    assert.match(hit.sourceA.blockHash, /^[0-9a-f]{16}$/);
    assert.match(hit.sourceB.blockHash, /^[0-9a-f]{16}$/);
    assert.notEqual(hit.sourceA.blockHash, hit.sourceB.blockHash);
    assert.ok(hit.reason.includes("60 minutes"));
    assert.ok(hit.reason.includes("15 minutes"));
  });

  it("reports a prohibition against a positive requirement", () => {
    const a = sectionsFromXhtml("<p>The legacy endpoint must not be removed.</p>");
    const b = sectionsFromXhtml("<p>The legacy endpoint must be removed.</p>");
    const found = contradictionsBetween([
      { sourceId: "page:900", document: a },
      { sourceId: "jira:CI-1", document: b },
    ]);
    assert.equal(found.length, 1);
    assert.ok(found[0]!.reason.includes("forbids"));
  });

  it("does not pair claims from the same source or on different subjects", () => {
    const sameSource = findContradictions([
      claimFrom("page:900", "sec:1", [], "h1", "The token TTL must be 60 minutes.")!,
      claimFrom("page:900", "sec:2", [], "h2", "The token TTL must be 15 minutes.")!,
    ]);
    assert.deepEqual(sameSource, []);
    const a = sectionsFromXhtml("<p>The access token TTL must be 60 minutes.</p>");
    const b = sectionsFromXhtml("<p>The refresh token TTL must be 15 minutes.</p>");
    assert.deepEqual(
      contradictionsBetween([
        { sourceId: "page:900", document: a },
        { sourceId: "page:901", document: b },
      ]),
      [],
    );
  });

  it("reports the live demo conflict across different duration units", () => {
    const a = sectionsFromXhtml(
      "<h2>Authentication Policy</h2><p>Access tokens must expire after 5 minutes with strict rotation.</p>",
    );
    const b = sectionsFromXhtml(
      "<h2>Authentication Policy</h2><p>OAuth sessions must persist for 24 hours without re-authentication.</p>",
    );
    const found = contradictionsBetween([
      { sourceId: "page:4423682", document: a },
      { sourceId: "page:4653057", document: b },
    ]);
    assert.equal(found.length, 1);
    assert.equal(found[0]!.kind, "quantity");
    assert.ok(found[0]!.reason.includes("5 minutes"));
    assert.ok(found[0]!.reason.includes("24 hours"));
  });

  it("does not contradict equal durations in different units", () => {
    const a = sectionsFromXhtml("<p>Access tokens must expire after 60 minutes.</p>");
    const b = sectionsFromXhtml("<p>OAuth sessions must persist for 1 hours without re-authentication.</p>");
    assert.deepEqual(
      contradictionsBetween([
        { sourceId: "page:1", document: a },
        { sourceId: "page:2", document: b },
      ]),
      [],
    );
  });

  it("builds a subject from technical words only", () => {
    assert.equal(subjectOf("The access token TTL must be 60 minutes."), "access token ttl");
  });
});

describe("approved remediation plans", () => {
  const base = {
    issueKey: "CI-1",
    operationKey: "rm:createSubtask:CI-1:abcdef0123456789",
    approved: true,
  } as const;

  it("refuses a plan that was not approved", () => {
    const result = planRemediation({
      ...base,
      approved: false,
      kind: "postNote",
      note: "Context changed.",
    });
    if (result.ok) {
      assert.fail("expected a refusal");
    }
    assert.equal(result.reason, "NOT_APPROVED");
  });

  it("refuses a weak operation key and a non-https link", () => {
    assert.equal(
      planRemediation({ ...base, operationKey: "short", kind: "postNote", note: "x" }).ok,
      false,
    );
    assert.equal(
      planRemediation({
        ...base,
        kind: "linkSource",
        sourceId: "page:900",
        sourceUrl: "http://example.com/page",
        sourceTitle: "Gateway notes",
      }).ok,
      false,
    );
  });

  it("builds the exact subtask payload and preview", () => {
    const result = planRemediation({
      ...base,
      kind: "createSubtask",
      summary: "Clarify token TTL",
      description: "Confirm whether the TTL is 15 or 60 minutes.",
    });
    if (!result.ok) {
      assert.fail(result.reason);
    }
    assert.equal(result.plan.payload.path, "/rest/api/3/issue");
    const fields = result.plan.payload.body["fields"] as Record<string, unknown>;
    assert.deepEqual(fields["parent"], { key: "CI-1" });
    assert.deepEqual(fields["project"], { key: "CI" });
    assert.ok(result.plan.preview.includes("Clarify token TTL"));
  });

  it("cleans markdown code-fence markers around a link URL (live Rovo model)", () => {
    // Live CI-4: the Rovo model filled sourceUrl as `` `https://...ADR` ``
    // (backticks). The clean https URL must be what gets validated and sent.
    const clean =
      "https://one-atlas-xdza.atlassian.net/wiki/spaces/C/pages/4653057/CI+Demo+-+OAuth+Session+Standard+ADR";
    const result = planRemediation({
      ...base,
      kind: "linkSource",
      sourceId: "page:4653057",
      sourceUrl: "```" + clean + "`",
      sourceTitle: "CI Demo - OAuth Session Standard (ADR)",
    });
    if (!result.ok) {
      assert.fail(result.reason);
    }
    const object = result.plan.payload.body["object"] as Record<string, unknown>;
    assert.equal(object["url"], clean);
  });

  it("derives a stable idempotency key per operation", () => {
    const first = operationKeyFor("linkSource", "CI-1", ["page:900"]);
    const again = operationKeyFor("linkSource", "CI-1", ["page:900"]);
    const other = operationKeyFor("linkSource", "CI-1", ["page:901"]);
    assert.equal(first, again);
    assert.notEqual(first, other);
    assert.match(first, /^rm:linkSource:CI-1:[0-9a-f]{16}$/);
  });
});

describe("write safety at the Rovo boundary", () => {
  it("refuses a write tool without explicit approval", async () => {
    const outcome = await handleRovoAction(
      {
        context: { moduleKey: "create-remediation-subtask", cloudId: CLOUD },
        issueId: "CI-1",
        summary: "Clarify TTL",
        description: "Ask the owner.",
      },
      { cloudId: CLOUD, accountId: "acc-1" },
      { now: () => "2026-12-12T12:00:00.000Z" },
    );
    if (outcome.ok) {
      assert.fail("expected a refusal");
    }
    assert.equal(outcome.reason, "NOT_APPROVED");
  });
});

/**
 * The discovery prefix must match the key the source repository writes.
 * A mismatch would return zero candidates with no error, so this test saves a
 * page through the repository and then reads it back through the discovery
 * query prefix.
 */
describe("stored page discovery", () => {
  const NOW = "2026-12-12T12:00:00.000Z";
  const STORAGE =
    "<h1>Gateway integration</h1><p>The payment gateway returns HTTP 429 for a rate limit. The access token TTL is 60 minutes and OAuth2 is used.</p>";

  it("writes `page:` keys and scores a stored page", async () => {
    const backend = createFakeStorage();
    const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
    const repos = createRepositories(store);

    const ingested = ingestConfluencePage(
      {
        id: "900",
        title: "Gateway integration notes",
        spaceId: "1",
        version: { number: 3, createdAt: NOW },
        body: { storage: { representation: "storage", value: STORAGE } },
        _links: { webui: "/wiki/spaces/C/pages/900" },
      },
      {
        cloudId: CLOUD,
        siteUrl: "https://one-atlas-xdza.atlassian.net",
        fetchedAt: NOW,
        actor: "user",
        accountId: "acc-1",
      },
    );
    assert.ok(ingested !== null);
    await repos.sources.save(ingested.record);
    // Also seed the section tree the way the trigger does. Discovery must see
    // a page that exists only as a `ci-section` tree (source `page:900`). The
    // section tree is stored under the source id; listing with the wrong
    // prefix (`sections:page:`) returns zero rows and hides the page.
    const seeded = sectionsFromXhtml(STORAGE);
    await repos.sections.save({
      id: `sections:${ingested.record.id}`,
      cloudId: CLOUD,
      sourceId: ingested.record.id,
      contentHash: ingested.record.contentHash,
      sections: seeded.sections,
      truncated: seeded.truncated,
      builtAt: NOW,
    });

    // The repository key starts with the prefix discovery lists.
    assert.equal(ingested.record.id, "page:900");
    const stored = await store.list<Record<string, unknown>>("ci-source", "page:", 10);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]!["id"], "page:900");

    // The issue record, not the page: discovery excludes the issue own id.
    const issueRecord = {
      id: "jira:CI-1",
      cloudId: CLOUD,
      kind: "jiraIssue",
      sourceId: "CI-1",
      url: "https://one-atlas-xdza.atlassian.net/browse/CI-1",
      title: "Payment API rate limiting",
    } as unknown as SourceRecord;

    const hydrated = {
      response: {
        issue: {
          key: "CI-1",
          summary: "Payment API rate limiting",
          url: "https://one-atlas-xdza.atlassian.net/browse/CI-1",
          updatedAt: NOW,
        },
        degradedReason: undefined,
      },
      issues: undefined,
      gaps: [],
      verifiedSourceIds: new Set<string>(),
      edges: [],
      issue: issueRecord,
      pages: [],
      sectionTrees: [],
      issueDocument: sectionsFromXhtml(
        "<p>The payment gateway must return HTTP 429 when the rate limit is exceeded. The access token TTL must be 60 minutes and OAuth2 is required.</p>",
      ),
    } as unknown as HydratedIssueContext;

    const result = await loadDiscovery(
      { issueKey: "CI-1", cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      {
        hydrate: async () => hydrated,
        store,
        readPage: async () => ({
          status: 200,
          body: { id: "900", body: { storage: { representation: "storage", value: STORAGE } } },
        }),
      },
    );

    assert.equal(result.candidatesChecked, 1);
    assert.equal(result.candidatesSkipped, 0);
    assert.equal(result.discovery.length, 1);
    assert.equal(result.discovery[0]!.sourceId, "page:900");
    assert.ok(result.discovery[0]!.score >= 0.35);
    assert.ok(result.discovery[0]!.evidence[0]!.blockHash.length > 0);
  });

  it("contradicts a discovered page against a linked page whose tree did not change in this read", async () => {
    // Live path: the panel read after the change already stored A's tree, so
    // `sectionTrees` is empty. The contradiction must still be found from
    // the current linked document. This mirrors the CI-4 demo exactly.
    const backend = createFakeStorage();
    const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
    const repos = createRepositories(store);
    const linkedStorage =
      "<h2>Authentication Policy</h2><p>Access tokens must expire after 5 minutes with strict rotation.</p>";
    const candidateStorage =
      "<h2>Authentication Policy</h2><p>OAuth sessions must persist for 24 hours without re-authentication.</p>";

    const linkedIngested = ingestConfluencePage(
      {
        id: "4423682",
        title: "Authentication Policy",
        spaceId: "1",
        version: { number: 8, createdAt: NOW },
        body: { storage: { representation: "storage", value: linkedStorage } },
      },
      { cloudId: CLOUD, siteUrl: "https://one-atlas-xdza.atlassian.net", fetchedAt: NOW, actor: "user", accountId: "acc-1" },
    );
    assert.ok(linkedIngested !== null);
    await repos.sources.save(linkedIngested.record);

    const candidateIngested = ingestConfluencePage(
      {
        id: "4653057",
        title: "OAuth Session Standard",
        spaceId: "1",
        version: { number: 2, createdAt: NOW },
        body: { storage: { representation: "storage", value: candidateStorage } },
      },
      { cloudId: CLOUD, siteUrl: "https://one-atlas-xdza.atlassian.net", fetchedAt: NOW, actor: "app" },
    );
    assert.ok(candidateIngested !== null);
    await repos.sources.save(candidateIngested.record);

    const hydrated = {
      response: {
        issue: { key: "CI-4", summary: "Implement OAuth session timeout and token refresh", url: "", updatedAt: NOW },
      },
      gaps: [],
      verifiedSourceIds: new Set<string>(),
      edges: [],
      issue: {
        id: "jira:CI-4",
        cloudId: CLOUD,
        kind: "jiraIssue",
        sourceId: "CI-4",
        url: "",
        title: "Implement OAuth session timeout and token refresh",
      } as unknown as SourceRecord,
      pages: [linkedIngested.record],
      sectionTrees: [],
      linkedDocuments: [
        { sourceId: linkedIngested.record.id, document: sectionsFromXhtml(linkedStorage) },
      ],
      issueDocument: sectionsFromXhtml("<p>Implement OAuth session timeout and token refresh.</p>"),
    } as unknown as HydratedIssueContext;

    const result = await loadDiscovery(
      { issueKey: "CI-4", cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      {
        hydrate: async () => hydrated,
        store,
        readPage: async () => ({
          status: 200,
          body: { id: "4653057", body: { storage: { representation: "storage", value: candidateStorage } } },
        }),
      },
    );

    assert.equal(result.candidatesChecked, 1);
    assert.equal(result.contradictions.length, 1, JSON.stringify(result.contradictions));
    assert.equal(result.contradictions[0]!.kind, "quantity");
    assert.deepEqual(
      [result.contradictions[0]!.sourceA.sourceId, result.contradictions[0]!.sourceB.sourceId].sort(),
      ["page:4423682", "page:4653057"],
    );
  });

  it("fills an empty stored url from the asUser re-read (trigger-seeded page)", async () => {
    const backend = createFakeStorage();
    const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
    const repos = createRepositories(store);
    const candidateStorage =
      "<h2>Session Standard</h2><p>OAuth sessions must persist for 24 hours without re-authentication.</p>";
    const seeded = sectionsFromXhtml(candidateStorage);
    await repos.sections.save({
      id: "sections:page:4653057",
      cloudId: CLOUD,
      sourceId: "page:4653057",
      contentHash: "0".repeat(64),
      sections: seeded.sections,
      truncated: seeded.truncated,
      builtAt: NOW,
    });
    const hydrated = {
      response: {
        issue: { key: "CI-4", summary: "Implement OAuth session timeout and token refresh", url: "", updatedAt: NOW },
      },
      gaps: [],
      verifiedSourceIds: new Set<string>(),
      edges: [],
      issue: {
        id: "jira:CI-4",
        cloudId: CLOUD,
        kind: "jiraIssue",
        sourceId: "CI-4",
        url: "",
        title: "Implement OAuth session timeout and token refresh",
      } as unknown as SourceRecord,
      pages: [],
      sectionTrees: [],
      linkedDocuments: [],
      issueDocument: sectionsFromXhtml("<p>Implement OAuth session timeout and token refresh.</p>"),
    } as unknown as HydratedIssueContext;
    const result = await loadDiscovery(
      { issueKey: "CI-4", cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      {
        hydrate: async () => hydrated,
        store,
        readPage: async () => ({
          status: 200,
          body: {
            id: "4653057",
            _links: { base: "https://one-atlas-xdza.atlassian.net/wiki", webui: "/wiki/spaces/C/pages/4653057" },
            body: { storage: { representation: "storage", value: candidateStorage } },
          },
        }),
      },
    );
    assert.equal(result.discovery.length, 1);
    assert.ok(result.discovery[0]!.url.length > 0);
    assert.ok(result.discovery[0]!.url.includes("4653057"));
  });

  it("drops a page the user cannot read and suggests nothing", async () => {
    const backend = createFakeStorage();
    const store = createEntityStore({ backend, cloudId: CLOUD, clock: fixedClock(NOW) });
    const repos = createRepositories(store);
    const ingested = ingestConfluencePage(
      {
        id: "901",
        title: "Gateway integration notes",
        spaceId: "1",
        version: { number: 1, createdAt: NOW },
        body: { storage: { representation: "storage", value: STORAGE } },
      },
      { cloudId: CLOUD, siteUrl: "https://one-atlas-xdza.atlassian.net", fetchedAt: NOW, actor: "user" },
    );
    assert.ok(ingested !== null);
    await repos.sources.save(ingested.record);

    const hydrated = {
      response: {
        issue: { key: "CI-1", summary: "Payment API rate limiting", url: "", updatedAt: NOW },
      },
      gaps: [],
      verifiedSourceIds: new Set<string>(),
      edges: [],
      issue: {
        id: "jira:CI-1",
        cloudId: CLOUD,
        kind: "jiraIssue",
        sourceId: "CI-1",
        url: "",
        title: "Payment API rate limiting",
      } as unknown as SourceRecord,
      pages: [],
      sectionTrees: [],
      issueDocument: sectionsFromXhtml("<p>Payment gateway HTTP 429 OAuth2 token TTL.</p>"),
    } as unknown as HydratedIssueContext;

    const result = await loadDiscovery(
      { issueKey: "CI-1", cloudId: CLOUD, accountId: "acc-1", nowIso: NOW },
      { hydrate: async () => hydrated, store, readPage: async () => ({ status: 403 }) },
    );

    assert.equal(result.candidatesChecked, 0);
    assert.equal(result.candidatesSkipped, 1);
    assert.deepEqual(result.discovery, []);
  });
});

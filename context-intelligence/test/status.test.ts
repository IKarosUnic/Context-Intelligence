/**
 * Task 1 validation tests for the deterministic status contract.
 * Run: npm test   (node --experimental-strip-types --test test/*.test.ts)
 * These tests import only the dependency-free shared module.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildHealthResponse,
  sanitizeIdentityMode,
  sanitizeIssueKey,
  sanitizeSurface,
} from "../src/shared/status.ts";

const NOW = "2026-12-10T00:00:00.000Z";

test("health response is operational with exact evidence fields", () => {
  const res = buildHealthResponse(
    { surface: "globalPage", identityMode: "asUser", nowIso: NOW },
    null,
  );
  assert.equal(res.app, "Context Intelligence");
  assert.equal(res.status, "operational");
  assert.equal(res.surface, "globalPage");
  assert.equal(res.issueKey, null);
  assert.equal(res.identityMode, "asUser");
  assert.equal(res.jiraReadable, null);
  assert.equal(res.checkedAt, NOW);
  assert.match(res.message, /global page/);
});

test("panel response keeps a valid issue key and readability", () => {
  const res = buildHealthResponse(
    { surface: "issuePanel", issueKey: "proj-42", identityMode: "asUser", nowIso: NOW },
    true,
  );
  assert.equal(res.issueKey, "PROJ-42");
  assert.equal(res.jiraReadable, true);
  assert.match(res.message, /PROJ-42/);
});

test("invalid issue keys are rejected, never passed through", () => {
  assert.equal(sanitizeIssueKey("not a key"), null);
  assert.equal(sanitizeIssueKey(""), null);
  assert.equal(sanitizeIssueKey(12345), null);
  assert.equal(sanitizeIssueKey(undefined), null);
  assert.equal(sanitizeIssueKey(null), null);
  assert.equal(sanitizeIssueKey("A-1"), null);
});

test("valid issue keys are normalised to upper case", () => {
  assert.equal(sanitizeIssueKey(" abc_1-9 "), "ABC_1-9");
  assert.equal(sanitizeIssueKey("OPS-123"), "OPS-123");
});

test("unknown inputs fall back to safe defaults", () => {
  assert.equal(sanitizeSurface("globalPage"), "globalPage");
  assert.equal(sanitizeSurface("anything-else"), "issuePanel");
  assert.equal(sanitizeSurface(undefined), "issuePanel");
  assert.equal(sanitizeIdentityMode("asApp"), "asApp");
  assert.equal(sanitizeIdentityMode("root"), "unknown");
  assert.equal(sanitizeIdentityMode(undefined), "unknown");
});

test("response stays deterministic for identical inputs (no LLM)", () => {
  const req = {
    surface: "issuePanel" as const,
    issueKey: "CI-7",
    identityMode: "asUser" as const,
    nowIso: NOW,
  };
  const a = buildHealthResponse(req, false);
  const b = buildHealthResponse(req, false);
  assert.deepEqual(a, b);
});

test("empty timestamp falls back to a generated ISO timestamp", () => {
  const res = buildHealthResponse(
    { surface: "globalPage", identityMode: "unknown", nowIso: "" },
    null,
  );
  assert.ok(!Number.isNaN(Date.parse(res.checkedAt)));
});

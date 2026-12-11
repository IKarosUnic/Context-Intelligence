/**
 * Authorization and disclosure tests (step 2.6, item 2).
 * The mapping from an upstream status to an outcome is fixed, and no denial
 * message may contain an id or a title.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyStatus,
  denialFor,
  isEvidenceVisible,
  mayCiteUnreadSource,
  type ReadOutcome,
} from "../src/core/authz.ts";

test("every documented status maps to exactly one outcome", () => {
  assert.equal(classifyStatus(200), "ok");
  assert.equal(classifyStatus(204), "ok");
  assert.equal(classifyStatus(401), "forbidden");
  assert.equal(classifyStatus(403), "forbidden");
  assert.equal(classifyStatus(404), "notFound");
  assert.equal(classifyStatus(410), "notFound");
  assert.equal(classifyStatus(429), "unavailable");
  assert.equal(classifyStatus(500), "unavailable");
  assert.equal(classifyStatus(0), "unavailable");
});

test("a 403 is never reported as 404, and a 404 is never reported as 403", () => {
  assert.equal(denialFor("forbidden", "page").httpStatus, 403);
  assert.equal(denialFor("notFound", "page").httpStatus, 404);
  assert.equal(denialFor("unavailable", "page").httpStatus, 503);
  assert.equal(denialFor("forbidden", "issue").code, "FORBIDDEN");
  assert.equal(denialFor("notFound", "issue").code, "NOT_FOUND");
});

test("a denial message names no id, title or url", () => {
  const outcomes: Array<Exclude<ReadOutcome, "ok">> = ["forbidden", "notFound", "unavailable"];
  for (const outcome of outcomes) {
    for (const subject of ["issue", "page"] as const) {
      const denial = denialFor(outcome, subject);
      assert.doesNotMatch(denial.message, /\d{3,}/);
      assert.doesNotMatch(denial.message, /https?:/);
      assert.equal(denial.message.includes("PROJ-"), false);
    }
  }
});

test("a forbidden page does not reveal that it exists", () => {
  assert.equal(denialFor("forbidden", "page").revealsExistence, false);
});

test("only a readable source may be evidence", () => {
  assert.equal(isEvidenceVisible("ok"), true);
  assert.equal(isEvidenceVisible("forbidden"), false);
  assert.equal(isEvidenceVisible("notFound"), false);
  assert.equal(isEvidenceVisible("unavailable"), false);
});

test("an unread source is never cited, whatever the outcome", () => {
  const outcomes: ReadOutcome[] = ["ok", "forbidden", "notFound", "unavailable"];
  for (const outcome of outcomes) {
    assert.equal(mayCiteUnreadSource(outcome), false);
  }
});

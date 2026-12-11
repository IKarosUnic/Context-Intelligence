/** SHA-256 correctness: known vectors plus a cross-check with node:crypto. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sha256Hex } from "../src/core/sha256.ts";

test("SHA-256 matches known vectors", () => {
  assert.equal(
    sha256Hex(""),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  assert.equal(
    sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.equal(
    sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  );
});

test("SHA-256 matches node:crypto across sizes and unicode", () => {
  const samples = [
    "a",
    "€ ünïcode ✓ 日本語",
    "x".repeat(55),
    "x".repeat(56),
    "x".repeat(63),
    "x".repeat(64),
    "x".repeat(65),
    "x".repeat(1000),
  ];
  for (const sample of samples) {
    const expected = createHash("sha256").update(sample, "utf8").digest("hex");
    assert.equal(sha256Hex(sample), expected, `mismatch for length ${sample.length}`);
  }
});

test("SHA-256 output is stable and 64 lowercase hex chars", () => {
  const first = sha256Hex("Context Intelligence");
  const second = sha256Hex("Context Intelligence");
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/);
});

/**
 * Entity storage adapter (step 2.1, revised in 2.6, resilience in L3).
 *
 * This file has no Forge import on purpose. It talks to a small
 * `StorageBackend` interface, so the same code runs on:
 * - a fake backend in tests,
 * - the Forge Key-Value Store through `kvsBackend.ts`.
 *
 * Guards enforced here, in code, for every write and read:
 * - value size <= 240 KiB (current Forge limit),
 * - key length <= 500 chars and the documented key pattern,
 * - object depth <= 31,
 * - `cloudId` must match the installation, or the row is invisible (P7 / K8).
 *
 * L3 additions:
 * - Version metadata (`__rev`, `__etag`) on the critical types, so a caller can
 *   detect that a row changed under it. Metadata never leaves this module: a
 *   read returns the caller's value, not the bookkeeping.
 * - `updateWithRetry`: read, mutate, write under a short lock, with exponential
 *   backoff and jitter. Two parallel triggers on the same row cannot overwrite
 *   each other silently.
 * - Transparent sharding: one logical row above
 *   `POLICY_V1.maxShardThresholdBytes` is stored as `#p<n>` chunk rows plus an
 *   inline manifest. `get` and `list` put it back together, so the engine never
 *   sees a partial row.
 */

import { POLICY_V1, type EntityType } from "../core/policy";
import { sha256Hex } from "../core/sha256";
import type { Clock } from "../core/hooks";

export interface BackendListResult {
  rows: Array<{ key: string; value: unknown }>;
  /** True when more rows match than were returned. */
  truncated: boolean;
}

export interface StorageBackend {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Rows whose key starts with `prefix`, capped, with a truncation flag. */
  list(prefix: string, limit: number): Promise<BackendListResult>;
  /**
   * Atomic insert-if-absent, when the backend supports it.
   * Resolves true when the row was written, false when it already existed.
   */
  putIfAbsent?(key: string, value: unknown): Promise<boolean>;
}

export type StoreErrorCode =
  | "KEY_TOO_LONG"
  | "KEY_INVALID"
  | "VALUE_NOT_OBJECT"
  | "VALUE_TOO_LARGE"
  | "VALUE_TOO_DEEP"
  | "CLOUD_ID_MISSING"
  | "CLOUD_ID_MISMATCH"
  | "SHARD_INCOMPLETE"
  | "OCC_CONFLICT";

export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(code: StoreErrorCode, message: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

/** A write that lost the optimistic-concurrency check. Retryable. */
export class OccConflictError extends StoreError {
  constructor(message: string) {
    super("OCC_CONFLICT", message);
    this.name = "OccConflictError";
  }
}

/** Documented KVS/CE key pattern (500 char max). */
const KEY_PATTERN = /^(?!\s+$)[a-zA-Z0-9:._\s#-]+$/;

/** Bookkeeping fields. Stripped from every value this module returns. */
const META_REV = "__rev";
const META_ETAG = "__etag";
const META_SHARD = "__shard";
const META_SHARD_PART = "__shardPart";
const META_PART_OF = "__of";
const META_PART_INDEX = "__index";
/** Lock rows live under the entity prefix and are not entities. */
const META_LOCK = "__lock";

/**
 * Types where a lost update is a real data loss: the graph edges, the gaps,
 * the impact reports, the assessments, the section trees and the DLQ.
 */
export const VERSIONED_TYPES: ReadonlySet<EntityType> = new Set<EntityType>([
  "ci-edge",
  "ci-gap",
  "ci-impact",
  "ci-assessment",
  "ci-section",
  "ci-dlq",
]);

const UTF8_ENCODER = new TextEncoder();

/**
 * Exact UTF-8 byte length of a string.
 * `Buffer.byteLength` when the runtime has it, `TextEncoder` otherwise. Never
 * `String.length`: a code unit is not a byte.
 */
export function utf8Bytes(text: string): number {
  if (typeof Buffer !== "undefined" && typeof Buffer.byteLength === "function") {
    return Buffer.byteLength(text, "utf8");
  }
  return UTF8_ENCODER.encode(text).length;
}

/** Exact UTF-8 byte length of the serialized value, as the platform stores it. */
export function byteSize(value: unknown): number {
  return utf8Bytes(JSON.stringify(value));
}

export function objectDepth(value: unknown, depth = 0): number {
  if (value === null || typeof value !== "object") {
    return depth;
  }
  let max = depth;
  for (const child of Object.values(value as Record<string, unknown>)) {
    const childDepth = objectDepth(child, depth + 1);
    if (childDepth > max) {
      max = childDepth;
    }
  }
  return max;
}

export function buildKey(type: EntityType, key: string): string {
  const full = `${type}:${key}`;
  if (full.length > POLICY_V1.maxKeyChars) {
    throw new StoreError("KEY_TOO_LONG", `key exceeds ${POLICY_V1.maxKeyChars} chars`);
  }
  if (!KEY_PATTERN.test(full)) {
    throw new StoreError("KEY_INVALID", "key does not match the Forge key pattern");
  }
  return full;
}

/** JSON with sorted keys, so the same content always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([name, item]) => `${JSON.stringify(name)}:${canonicalJson(item)}`)
    .join(",")}}`;
}

/** Content etag: hash of the value without its bookkeeping fields. */
export function contentEtag(value: unknown): string {
  const body = isRecord(value) ? stripStoreMeta(value) : value;
  return sha256Hex(canonicalJson(body));
}

export function assertStorable(value: unknown): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new StoreError("VALUE_NOT_OBJECT", "stored values must be objects");
  }
  const size = byteSize(value);
  if (size > POLICY_V1.maxValueBytes) {
    throw new StoreError(
      "VALUE_TOO_LARGE",
      `value is ${size} bytes; limit is ${POLICY_V1.maxValueBytes}`,
    );
  }
  if (objectDepth(value) > POLICY_V1.maxObjectDepth) {
    throw new StoreError("VALUE_TOO_DEEP", "value exceeds the object depth limit");
  }
}

/**
 * A versioned type may exceed one value, because this store shards it. Other
 * types keep the hard single-value limit.
 */
function assertStorableRow(value: unknown, shardable: boolean): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new StoreError("VALUE_NOT_OBJECT", "stored values must be objects");
  }
  const size = byteSize(value);
  const limit = shardable
    ? POLICY_V1.maxShardParts * POLICY_V1.shardChunkBytes
    : POLICY_V1.maxValueBytes;
  if (size > limit) {
    throw new StoreError("VALUE_TOO_LARGE", `value is ${size} bytes; limit is ${limit}`);
  }
  if (objectDepth(value) > POLICY_V1.maxObjectDepth) {
    throw new StoreError("VALUE_TOO_DEEP", "value exceeds the object depth limit");
  }
}

export interface VersionMeta {
  rev: number;
  etag: string;
}

export interface UpdateResult<T> {
  /** `null` when the mutator asked to skip the write. */
  value: T | null;
  attempts: number;
}

export interface UpdateOptions {
  /** Reject the write when the stored row is not this exact version. */
  expectedEtag?: string;
  maxAttempts?: number;
}

export interface EntityStore {
  readonly cloudId: string;
  put(type: EntityType, key: string, value: Record<string, unknown>): Promise<void>;
  get<T extends Record<string, unknown>>(type: EntityType, key: string): Promise<T | undefined>;
  putIfAbsent(
    type: EntityType,
    key: string,
    value: Record<string, unknown>,
  ): Promise<boolean>;
  list<T extends Record<string, unknown>>(
    type: EntityType,
    keyPrefix: string,
    limit?: number,
  ): Promise<T[]>;
  listWithMeta<T extends Record<string, unknown>>(
    type: EntityType,
    keyPrefix: string,
    limit?: number,
  ): Promise<{ rows: T[]; truncated: boolean }>;
  remove(type: EntityType, key: string): Promise<void>;
  /** Stored version of one row, or undefined. No value is returned. */
  getVersion(type: EntityType, key: string): Promise<VersionMeta | undefined>;
  /** Write one row with a new revision. Rejects `expectedEtag` mismatches. */
  putVersioned(
    type: EntityType,
    key: string,
    value: Record<string, unknown>,
    expectedEtag?: string,
  ): Promise<VersionMeta>;
  /**
   * Read, mutate and write one row under a short lock, with retries.
   * The mutator returns `null` to skip the write.
   */
  updateWithRetry<T>(
    type: EntityType,
    key: string,
    mutate: (current: T | undefined) => T | null | Promise<T | null>,
    options?: UpdateOptions,
  ): Promise<UpdateResult<T>>;
}

export interface StoreOptions {
  backend: StorageBackend;
  cloudId: string;
  clock: Clock;
  /** Injectable for tests. Defaults to a timer. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable jitter source in [0, 1). Defaults to Math.random. */
  random?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The caller's value: every bookkeeping field removed. */
export function stripStoreMeta(value: Record<string, unknown>): Record<string, unknown> {
  const {
    [META_REV]: _rev,
    [META_ETAG]: _etag,
    [META_SHARD]: _shard,
    [META_SHARD_PART]: _part,
    [META_PART_OF]: _of,
    [META_PART_INDEX]: _index,
    [META_LOCK]: _lock,
    ...rest
  } = value;
  return rest;
}

function metaOf(value: unknown): VersionMeta | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const rev = value[META_REV];
  const etag = value[META_ETAG];
  if (typeof rev === "number" && typeof etag === "string") {
    return { rev, etag };
  }
  return undefined;
}

function shardPartsOf(value: unknown): number | null {
  if (!isRecord(value)) {
    return null;
  }
  const shard = value[META_SHARD];
  if (!isRecord(shard) || typeof shard.parts !== "number") {
    return null;
  }
  return shard.parts;
}

/** True when the backend row is one chunk of a larger logical row. */
export function isShardPart(value: unknown): boolean {
  return isRecord(value) && value[META_SHARD_PART] === true;
}

function partKeyOf(fullKey: string, index: number): string {
  const key = `${fullKey}#p${index}`;
  if (key.length > POLICY_V1.maxKeyChars) {
    throw new StoreError("KEY_TOO_LONG", "shard part key exceeds the key limit");
  }
  return key;
}

/**
 * Escaped UTF-8 size one code point adds to a JSON string body.
 * JSON.stringify escapes quotes, control characters and lone surrogates, so the
 * serialized form can be several times larger than the code point itself.
 */
export function escapedCharBytes(char: string): number {
  return utf8Bytes(JSON.stringify(char)) - 2;
}

/**
 * Split a JSON string into chunks that each fit `maxBytes` of UTF-8.
 * Exact: the running size is the escaped UTF-8 size, not `String.length`.
 */
export function splitIntoChunks(input: string, maxBytes: number): string[] {
  if (maxBytes <= 0) {
    throw new StoreError("VALUE_TOO_LARGE", "chunk size must be positive");
  }
  const chunks: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of input) {
    const charBytes = escapedCharBytes(char);
    if (bytes + charBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += charBytes;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

/** Exact serialized byte size of one shard chunk row. */
export function chunkRowBytes(
  cloudId: string,
  fullKey: string,
  index: number,
  data: string,
): number {
  return byteSize({
    cloudId,
    [META_SHARD_PART]: true,
    [META_PART_OF]: fullKey,
    [META_PART_INDEX]: index,
    data,
  });
}

/**
 * Split a serialized row body into chunk payloads whose **whole row** fits
 * `maxRowBytes` of UTF-8, overhead included.
 *
 * The budget is the row size, not the payload size: the key, the cloud id, the
 * metadata and JSON escaping all count. A multibyte or escape-heavy body can
 * therefore never produce a chunk row above the platform limit.
 */
export function splitIntoChunkRows(
  input: string,
  options: { cloudId: string; fullKey: string; maxRowBytes: number },
): string[] {
  const { cloudId, fullKey, maxRowBytes } = options;
  if (maxRowBytes <= 0) {
    throw new StoreError("VALUE_TOO_LARGE", "chunk size must be positive");
  }
  // Worst-case overhead: a three-digit part index.
  const overhead = chunkRowBytes(cloudId, fullKey, 999, "");
  const budget = maxRowBytes - overhead;
  if (budget < 64) {
    throw new StoreError("VALUE_TOO_LARGE", "row overhead leaves no room for a chunk");
  }

  const chunks: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of input) {
    const charBytes = escapedCharBytes(char);
    if (bytes + charBytes > budget && current.length > 0) {
      chunks.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += charBytes;
  }
  if (current.length > 0) {
    chunks.push(current);
  }

  // Exact final check: measure every real row, with its real index.
  for (let index = 0; index < chunks.length; index += 1) {
    const rowBytes = chunkRowBytes(cloudId, fullKey, index, chunks[index] as string);
    if (rowBytes > maxRowBytes) {
      throw new StoreError(
        "VALUE_TOO_LARGE",
        `shard chunk ${index} is ${rowBytes} bytes; limit is ${maxRowBytes}`,
      );
    }
  }
  return chunks;
}

/** Exponential backoff with jitter, bounded by `cap`. */
export function backoffDelay(
  attempt: number,
  baseMs: number,
  capMs: number,
  random: () => number,
): number {
  const exponential = Math.min(capMs, baseMs * 2 ** Math.max(0, attempt - 1));
  const jitter = random();
  const bounded = jitter < 0 ? 0 : jitter >= 1 ? 0.999 : jitter;
  // Half fixed, half random: a delay never exceeds the cap and never is zero.
  return Math.max(1, Math.round(exponential / 2 + (exponential / 2) * bounded));
}

/**
 * Create a tenant-bound store. `cloudId` is fixed at construction, so a caller
 * cannot read or write another installation's rows by passing a different id.
 */
export function createEntityStore(options: StoreOptions): EntityStore {
  const { backend, cloudId } = options;
  if (typeof cloudId !== "string" || cloudId.length === 0) {
    throw new StoreError("CLOUD_ID_MISSING", "cloudId is required");
  }
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = options.random ?? Math.random;

  /** The injected clock when it has the shape, the system clock otherwise. */
  function nowIso(): string {
    const clock: unknown = options.clock;
    if (clock !== null && typeof clock === "object" && typeof (clock as Clock).nowIso === "function") {
      return (clock as Clock).nowIso();
    }
    return new Date().toISOString();
  }

  function checkTenant(value: unknown): boolean {
    if (!isRecord(value)) {
      return false;
    }
    return value.cloudId === cloudId;
  }

  /** Read one logical row, reassembling a shard when the manifest says so. */
  async function readLogical(fullKey: string): Promise<Record<string, unknown> | undefined> {
    const stored = await backend.get(fullKey);
    if (!isRecord(stored) || isShardPart(stored)) {
      return undefined;
    }
    const parts = shardPartsOf(stored);
    if (parts === null) {
      return stored;
    }
    if (parts < 1 || parts > POLICY_V1.maxShardParts) {
      throw new StoreError("SHARD_INCOMPLETE", "shard manifest holds an invalid part count");
    }
    let body = "";
    for (let index = 0; index < parts; index += 1) {
      const chunk = await backend.get(partKeyOf(fullKey, index));
      if (!isRecord(chunk) || chunk[META_SHARD_PART] !== true || typeof chunk.data !== "string") {
        throw new StoreError("SHARD_INCOMPLETE", `shard part ${index} is missing`);
      }
      body += chunk.data;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new StoreError("SHARD_INCOMPLETE", "shard body is not valid JSON");
    }
    if (!isRecord(parsed)) {
      throw new StoreError("SHARD_INCOMPLETE", "shard body is not an object");
    }
    const meta = metaOf(stored);
    return meta === undefined ? parsed : { ...parsed, [META_REV]: meta.rev, [META_ETAG]: meta.etag };
  }

  /**
   * Write one logical row, sharding it when it is too large for one value.
   * Any chunk rows left over from a bigger earlier version are removed.
   */
  async function writeLogical(
    fullKey: string,
    value: Record<string, unknown>,
    rev: number,
  ): Promise<VersionMeta> {
    const body = stripStoreMeta(value);
    const etag = contentEtag(body);
    const previousParts = await currentPartCount(fullKey);

    if (byteSize(body) <= POLICY_V1.maxShardThresholdBytes) {
      const row = { ...body, [META_REV]: rev, [META_ETAG]: etag };
      assertStorable(row);
      await backend.put(fullKey, row);
      await deleteParts(fullKey, previousParts);
      return { rev, etag };
    }

    const json = JSON.stringify(body);
    const chunks = splitIntoChunkRows(json, {
      cloudId,
      fullKey,
      maxRowBytes: POLICY_V1.shardChunkBytes,
    });
    if (chunks.length > POLICY_V1.maxShardParts) {
      throw new StoreError(
        "VALUE_TOO_LARGE",
        `row needs ${chunks.length} shards; limit is ${POLICY_V1.maxShardParts}`,
      );
    }
    for (let index = 0; index < chunks.length; index += 1) {
      const chunkRow = {
        cloudId,
        [META_SHARD_PART]: true,
        [META_PART_OF]: fullKey,
        [META_PART_INDEX]: index,
        data: chunks[index] as string,
      };
      assertStorable(chunkRow);
      await backend.put(partKeyOf(fullKey, index), chunkRow);
    }
    // Write the manifest last: a reader never sees a manifest for missing parts.
    const manifest: Record<string, unknown> = {
      cloudId,
      [META_SHARD]: { parts: chunks.length, bytes: byteSize(body), etag },
      [META_REV]: rev,
      [META_ETAG]: etag,
    };
    if (typeof body.id === "string") {
      manifest.id = body.id;
    }
    await deleteParts(fullKey, { from: chunks.length, to: previousParts.to });
    assertStorable(manifest);
    await backend.put(fullKey, manifest);
    return { rev, etag };
  }

  async function currentPartCount(fullKey: string): Promise<{ from: number; to: number }> {
    const stored = await backend.get(fullKey);
    const parts = shardPartsOf(stored);
    return { from: 0, to: parts ?? 0 };
  }

  async function deleteParts(fullKey: string, range: { from: number; to: number }): Promise<void> {
    for (let index = range.from; index < range.to; index += 1) {
      await backend.delete(partKeyOf(fullKey, index));
    }
  }

  async function readVisible<T extends Record<string, unknown>>(
    fullKey: string,
  ): Promise<{ value: T; meta: VersionMeta | undefined } | undefined> {
    const stored = await readLogical(fullKey);
    if (stored === undefined || !checkTenant(stored)) {
      return undefined;
    }
    return { value: stripStoreMeta(stored) as T, meta: metaOf(stored) };
  }

  async function listWithMeta<T extends Record<string, unknown>>(
    type: EntityType,
    keyPrefix: string,
    limit = 100,
  ): Promise<{ rows: T[]; truncated: boolean }> {
    const prefix = `${type}:${keyPrefix}`;
    if (prefix.length > POLICY_V1.maxKeyChars) {
      throw new StoreError("KEY_TOO_LONG", `prefix exceeds ${POLICY_V1.maxKeyChars} chars`);
    }
    const result = await backend.list(prefix, limit);
    const rows: T[] = [];
    let sawPartRow = false;
    for (const entry of result.rows) {
      if (isShardPart(entry.value)) {
        sawPartRow = true;
        continue;
      }
      if (isRecord(entry.value) && entry.value[META_LOCK] === true) {
        // A lock is bookkeeping, never an entity.
        continue;
      }
      const parts = shardPartsOf(entry.value);
      const stored = parts === null ? entry.value : await readLogical(entry.key);
      if (!isRecord(stored) || !checkTenant(stored)) {
        continue;
      }
      rows.push(stripStoreMeta(stored) as T);
    }
    return {
      rows,
      // Chunk rows take space in the page, so a short list that contained one
      // may still have logical rows after it: say so instead of claiming a
      // complete list.
      truncated: result.truncated || (sawPartRow && rows.length < limit),
    };
  }

  async function writeVersioned(
    fullKey: string,
    value: Record<string, unknown>,
    expectedEtag?: string,
  ): Promise<VersionMeta> {
    const current = await readLogical(fullKey);
    const meta = metaOf(current);
    if (expectedEtag !== undefined && meta?.etag !== expectedEtag) {
      throw new OccConflictError("row changed after it was read");
    }
    const writable = stripStoreMeta(value);
    if (!checkTenant(writable)) {
      throw new StoreError("CLOUD_ID_MISMATCH", "value does not belong to this installation");
    }
    // A sharded body holds its own tenant field; the manifest keeps one too.
    return writeLogical(fullKey, writable, (meta?.rev ?? 0) + 1);
  }

  async function acquireLock(lockKey: string, nowIso: string): Promise<boolean> {
    const claim = { cloudId, [META_LOCK]: true, [META_PART_OF]: lockKey, expiresAt: nowIso };
    if (backend.putIfAbsent !== undefined) {
      const wrote = await backend.putIfAbsent(lockKey, claim);
      if (wrote) {
        return true;
      }
      // Steal a lock that outlived its TTL: the holder is gone.
      const held = await backend.get(lockKey);
      const expiresAt = isRecord(held) && typeof held.expiresAt === "string" ? held.expiresAt : null;
      if (expiresAt !== null && expiresAt < nowIso) {
        await backend.delete(lockKey);
        return (await backend.putIfAbsent(lockKey, claim)) === true;
      }
      return false;
    }
    const existing = await backend.get(lockKey);
    if (existing !== undefined && existing !== null) {
      return false;
    }
    await backend.put(lockKey, claim);
    return true;
  }

  return {
    cloudId,

    async put(type, key, value) {
      const fullKey = buildKey(type, key);
      assertStorableRow(value, VERSIONED_TYPES.has(type));
      if (!checkTenant(value)) {
        throw new StoreError("CLOUD_ID_MISMATCH", "value does not belong to this installation");
      }
      if (!VERSIONED_TYPES.has(type)) {
        await backend.put(fullKey, value);
        return;
      }
      await writeVersioned(fullKey, value);
    },

    async get<T extends Record<string, unknown>>(
      type: EntityType,
      key: string,
    ): Promise<T | undefined> {
      const visible = await readVisible<T>(buildKey(type, key));
      return visible?.value;
    },

    async putIfAbsent(type, key, value) {
      const fullKey = buildKey(type, key);
      assertStorable(value);
      if (!checkTenant(value)) {
        throw new StoreError("CLOUD_ID_MISMATCH", "value does not belong to this installation");
      }
      // One atomic attempt when the platform offers it: a duplicate insert must
      // not depend on a read that another invocation can overtake.
      if (backend.putIfAbsent !== undefined) {
        const row = VERSIONED_TYPES.has(type)
          ? { ...value, [META_REV]: 1, [META_ETAG]: contentEtag(value) }
          : value;
        return backend.putIfAbsent(fullKey, row);
      }
      const existing = await readLogical(fullKey);
      if (existing !== undefined && checkTenant(existing)) {
        return false;
      }
      if (VERSIONED_TYPES.has(type)) {
        await writeVersioned(fullKey, value);
      } else {
        await backend.put(fullKey, value);
      }
      return true;
    },

    listWithMeta,

    async list<T extends Record<string, unknown>>(
      type: EntityType,
      keyPrefix: string,
      limit = 100,
    ): Promise<T[]> {
      const result = await listWithMeta<T>(type, keyPrefix, limit);
      return result.rows;
    },

    async remove(type, key) {
      const fullKey = buildKey(type, key);
      const parts = shardPartsOf(await backend.get(fullKey));
      await backend.delete(fullKey);
      if (parts !== null) {
        await deleteParts(fullKey, { from: 0, to: parts });
      }
    },

    async getVersion(type, key) {
      const visible = await readVisible(buildKey(type, key));
      return visible?.meta;
    },

    async putVersioned(type, key, value, expectedEtag) {
      const fullKey = buildKey(type, key);
      assertStorableRow(value, true);
      return writeVersioned(fullKey, value, expectedEtag);
    },

    async updateWithRetry<T>(
      type: EntityType,
      key: string,
      mutate: (current: T | undefined) => T | null | Promise<T | null>,
      updateOptions: UpdateOptions = {},
    ): Promise<UpdateResult<T>> {
      const fullKey = buildKey(type, key);
      const lockKey = `${fullKey}#lock`;
      const maxAttempts = Math.max(1, updateOptions.maxAttempts ?? POLICY_V1.occMaxAttempts);
      // Waiting for a lock is not a failed attempt: it is another writer doing
      // its work. It has its own bounded budget, so contention cannot starve a
      // caller and cannot loop forever either.
      const maxLockWaits = maxAttempts * 4;
      let lastConflict: unknown = null;
      let attempt = 0;
      let lockWaits = 0;

      while (attempt < maxAttempts && lockWaits <= maxLockWaits) {
        const locked = await acquireLock(lockKey, nowIso());
        if (!locked) {
          lockWaits += 1;
          lastConflict = new OccConflictError(`row ${fullKey} is locked`);
          await sleep(
            backoffDelay(lockWaits, POLICY_V1.occBaseDelayMs, POLICY_V1.occMaxDelayMs, random),
          );
          continue;
        }
        attempt += 1;
        try {
          const current = await readLogical(fullKey);
          const meta = metaOf(current);
          if (updateOptions.expectedEtag !== undefined && meta?.etag !== updateOptions.expectedEtag) {
            throw new OccConflictError(`row ${fullKey} changed since it was read`);
          }
          const visible =
            current === undefined
              ? undefined
              : (stripStoreMeta(current) as unknown as T);
          const next = await mutate(visible);
          if (next === null) {
            return { value: null, attempts: attempt };
          }
          await writeVersioned(
            fullKey,
            next as unknown as Record<string, unknown>,
            meta?.etag,
          );
          return { value: next, attempts: attempt };
        } catch (error) {
          if (!(error instanceof OccConflictError)) {
            throw error;
          }
          lastConflict = error;
          await sleep(
            backoffDelay(attempt, POLICY_V1.occBaseDelayMs, POLICY_V1.occMaxDelayMs, random),
          );
        } finally {
          await backend.delete(lockKey).catch(() => undefined);
        }
      }

      throw lastConflict instanceof Error
        ? lastConflict
        : new OccConflictError(`row ${fullKey} could not be updated`);
    },
  };
}

/**
 * Entity storage adapter (step 2.1, revised in 2.6).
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
 * Step 2.6 changes:
 * - `list` reports whether it stopped at its cap, so a caller never treats a
 *   cut list as complete.
 * - `putIfAbsent` uses the backend's atomic write when it has one. Signal
 *   dedupe must not be a read-then-write race.
 */

import { POLICY_V1, type EntityType } from "../core/policy";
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
  | "CLOUD_ID_MISMATCH";

export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(code: StoreErrorCode, message: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

/** Documented KVS/CE key pattern (500 char max). */
const KEY_PATTERN = /^(?!\s+$)[a-zA-Z0-9:._\s#-]+$/;

export function byteSize(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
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

export interface EntityList {
  rows: Array<{ key: string; value: unknown }>;
  truncated: boolean;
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
}

export interface StoreOptions {
  backend: StorageBackend;
  cloudId: string;
  clock: Clock;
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

  function checkTenant(value: unknown): boolean {
    if (value === null || typeof value !== "object") {
      return false;
    }
    return (value as Record<string, unknown>).cloudId === cloudId;
  }

  async function put(
    type: EntityType,
    key: string,
    value: Record<string, unknown>,
  ): Promise<void> {
    const fullKey = buildKey(type, key);
    assertStorable(value);
    if (!checkTenant(value)) {
      throw new StoreError("CLOUD_ID_MISMATCH", "value does not belong to this installation");
    }
    await backend.put(fullKey, value);
  }

  async function get<T extends Record<string, unknown>>(
    type: EntityType,
    key: string,
  ): Promise<T | undefined> {
    const fullKey = buildKey(type, key);
    const stored = await backend.get(fullKey);
    if (!checkTenant(stored)) {
      return undefined;
    }
    return stored as T;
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
    const rows = result.rows
      .filter((row) => checkTenant(row.value))
      .map((row) => row.value as T);
    return {
      rows,
      truncated: result.truncated || rows.length < result.rows.length,
    };
  }

  return {
    cloudId,
    put,
    get,
    async putIfAbsent(type, key, value) {
      const fullKey = buildKey(type, key);
      assertStorable(value);
      if (!checkTenant(value)) {
        throw new StoreError("CLOUD_ID_MISMATCH", "value does not belong to this installation");
      }
      // One atomic attempt when the platform offers it: a duplicate insert must
      // not depend on a read that another invocation can overtake.
      if (backend.putIfAbsent !== undefined) {
        return backend.putIfAbsent(fullKey, value);
      }
      const existing = await get(type, key);
      if (existing !== undefined) {
        return false;
      }
      await put(type, key, value);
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
      await backend.delete(buildKey(type, key));
    },
  };
}

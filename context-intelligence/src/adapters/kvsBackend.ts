/**
 * `@forge/kvs` binding (step 2.2, revised in 2.6).
 *
 * Only documented Key-Value Store calls are used:
 * - `kvs.get`, `kvs.set` (with `keyPolicy`), `kvs.delete`;
 * - `kvs.query().where('key', WhereConditions.beginsWith(...)).limit(n).cursor(c).getMany()`.
 *
 * Documented behaviour this adapter relies on (checked 10 Dec 2026):
 * - a query returns up to 10 rows by default and at most 100;
 * - `getMany` returns `nextCursor` when more rows match;
 * - `where` supports only `key` and only one `beginsWith` condition;
 * - `kvs.set` with `keyPolicy: "FAIL_IF_EXISTS"` does not overwrite.
 *
 * Why KVS and not the Custom Entity Store: custom entities must be declared in
 * `manifest.yml` with typed attributes and indexes, become undeletable once
 * deployed, and block installs until indexes reach ACTIVE. That schema cannot be
 * checked without `forge lint` and a deploy. KVS needs only `storage:app`, and
 * this adapter keeps the same `StorageBackend` port.
 */

import type { BackendListResult, StorageBackend } from "./store";
import { POLICY_V1 } from "../core/policy";

export interface KvsQuery {
  where(property: "key", condition: unknown): KvsQuery;
  limit(limit: number): KvsQuery;
  cursor(after: string): KvsQuery;
  getMany<T>(): Promise<{ results: Array<{ key: string; value: T }>; nextCursor?: string }>;
}

export interface KvsSetOptions {
  keyPolicy?: "OVERRIDE" | "FAIL_IF_EXISTS";
}

/** The slice of `@forge/kvs` this adapter needs. The real client is cast to it. */
export interface KvsClient {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options?: KvsSetOptions): Promise<unknown>;
  delete(key: string): Promise<void>;
  query(): KvsQuery;
}

export interface CreateKvsBackendOptions {
  client: KvsClient;
  /** `WhereConditions.beginsWith` from `@forge/kvs`, injected to keep tests pure. */
  beginsWith: (prefix: string) => unknown;
  /** Upper bound for one list call. */
  maxList?: number;
  /** Hard cap on pages fetched for one list call. */
  maxPages?: number;
}

export function createKvsBackend(options: CreateKvsBackendOptions): StorageBackend {
  const { client, beginsWith } = options;
  const maxList = Math.min(options.maxList ?? 100, 100);
  const maxPages = options.maxPages ?? POLICY_V1.maxListPages;

  return {
    async get(key) {
      return client.get(key);
    },
    async put(key, value) {
      await client.set(key, value);
    },
    async delete(key) {
      await client.delete(key);
    },
    /**
     * Atomic insert. On any set error we read the key back:
     * - the row exists, so it was a duplicate insert -> false;
     * - the row does not exist, so the failure was not a conflict -> rethrow.
     * A storage error must not look like a duplicate event.
     */
    async putIfAbsent(key, value) {
      try {
        await client.set(key, value, { keyPolicy: "FAIL_IF_EXISTS" });
        return true;
      } catch (error) {
        const existing = await client.get(key);
        if (existing !== undefined && existing !== null) {
          return false;
        }
        throw error;
      }
    },
    async list(prefix, limit): Promise<BackendListResult> {
      const target = Math.max(1, Math.min(limit, maxList));
      const rows: Array<{ key: string; value: unknown }> = [];
      let cursor: string | undefined;

      for (let page = 0; page < maxPages; page += 1) {
        let query = client.query().where("key", beginsWith(prefix)).limit(target);
        if (cursor !== undefined) {
          query = query.cursor(cursor);
        }
        const result = await query.getMany<unknown>();
        rows.push(...result.results);

        if (rows.length >= target) {
          // A full page may or may not be the last one. A next cursor means it
          // is not: say so instead of reporting a complete list.
          const more = result.nextCursor !== undefined || result.results.length >= target;
          return { rows: rows.slice(0, target), truncated: more };
        }
        if (result.nextCursor === undefined) {
          return { rows, truncated: false };
        }
        cursor = result.nextCursor;
      }

      return { rows, truncated: true };
    },
  };
}

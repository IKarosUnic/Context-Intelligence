/** In-memory StorageBackend for tests. Not imported by production code. */

import type { BackendListResult, StorageBackend } from "../../src/adapters/store.ts";

export interface FakeStorage extends StorageBackend {
  readonly rows: Map<string, unknown>;
  readonly writes: number;
  readonly deletes: number;
}

export function createFakeStorage(): FakeStorage {
  const rows = new Map<string, unknown>();
  let writes = 0;
  let deletes = 0;

  return {
    rows,
    get writes() {
      return writes;
    },
    get deletes() {
      return deletes;
    },
    async get(key: string): Promise<unknown> {
      return rows.get(key);
    },
    async put(key: string, value: unknown): Promise<void> {
      writes += 1;
      rows.set(key, value);
    },
    async putIfAbsent(key: string, value: unknown): Promise<boolean> {
      if (rows.has(key)) {
        return false;
      }
      writes += 1;
      rows.set(key, value);
      return true;
    },
    async delete(key: string): Promise<void> {
      deletes += 1;
      rows.delete(key);
    },
    async list(prefix: string, limit: number): Promise<BackendListResult> {
      const matching = [...rows.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : 1));
      const capped = matching.slice(0, Math.max(1, limit));
      return {
        rows: capped.map(([key, value]) => ({ key, value })),
        truncated: matching.length > capped.length,
      };
    },
  };
}

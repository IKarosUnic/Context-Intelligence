/**
 * P1: the code index lives in app storage, per installation.
 *
 * A developer pastes a compact export (Graphify graph or a module list) on the
 * global page. The issue panel and Rovo read the same row, so both answer
 * "which modules relate to this requirement?" from one index. Nothing here
 * invents a path: `parseCodeIndex` drops every invalid entry.
 */

import kvs, { WhereConditions } from "@forge/kvs";
import { createEntityStore, type EntityStore } from "./store";
import { createKvsBackend } from "./kvsBackend";
import { systemClock } from "../core/hooks";
import { parseCodeIndex, type CodeIndex } from "../core/codeContext";

const CODE_INDEX_KEY = "index";
const MAX_STORED_MODULES = 800;

export interface StoredCodeIndex {
  index: CodeIndex;
  savedAt: string;
}

function storeFor(cloudId: string) {
  return createEntityStore({
    backend: createKvsBackend({
      client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
      beginsWith: WhereConditions.beginsWith,
    }),
    cloudId,
    clock: systemClock,
  });
}

export async function loadCodeIndex(
  cloudId: string,
  store?: EntityStore,
): Promise<StoredCodeIndex | null> {
  if (cloudId.length === 0) {
    return null;
  }
  try {
    const row = await (store ?? storeFor(cloudId)).get<Record<string, unknown>>("ci-code", CODE_INDEX_KEY);
    if (row === undefined) {
      return null;
    }
    const parsed = parseCodeIndex(row["index"]);
    if (parsed.index.modules.length === 0) {
      return null;
    }
    return {
      index: parsed.index,
      savedAt: typeof row["savedAt"] === "string" ? row["savedAt"] : "",
    };
  } catch {
    return null;
  }
}

export interface SaveCodeIndexResult {
  ok: boolean;
  modules: number;
  dropped: number;
  reason?: string;
  savedAt?: string;
}

/** Validate, cap and store one index. A bad payload writes nothing. */
export async function saveCodeIndex(
  cloudId: string,
  raw: unknown,
  nowIso: string,
  store?: EntityStore,
): Promise<SaveCodeIndexResult> {
  if (cloudId.length === 0) {
    return { ok: false, modules: 0, dropped: 0, reason: "NO_INSTALL_CONTEXT" };
  }
  const parsed = parseCodeIndex(raw);
  if (parsed.index.modules.length === 0) {
    return { ok: false, modules: 0, dropped: parsed.dropped, reason: "INVALID_INDEX" };
  }
  const capped: CodeIndex = {
    ...parsed.index,
    modules: parsed.index.modules.slice(0, MAX_STORED_MODULES),
  };
  try {
    await (store ?? storeFor(cloudId)).put("ci-code", CODE_INDEX_KEY, {
      cloudId,
      index: capped as unknown as Record<string, unknown>,
      savedAt: nowIso,
    });
    return { ok: true, modules: capped.modules.length, dropped: parsed.dropped, savedAt: nowIso };
  } catch {
    return { ok: false, modules: 0, dropped: parsed.dropped, reason: "STORAGE_UNAVAILABLE" };
  }
}

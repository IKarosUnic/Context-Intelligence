/**
 * P4: Cascade Acceptance Criteria remediation for all accessible issues
 * linked to an updated Confluence page.
 *
 * Always checks `approved === true` before any read on apply, hydrates each
 * issue via `asUser()`, hides/counts inaccessible issues without leaking keys,
 * and reuses `jiraWriter.ts` for diff previews and idempotent PUT writes.
 */

import kvs, { WhereConditions } from "@forge/kvs";
import { appendAudit, buildAuditRecord } from "../core/audit";
import type { TextDiffSegment } from "../core/adfDiff";
import { docEntityId } from "../core/graph";
import { systemClock, uuidIds, type Clock, type IdFactory } from "../core/hooks";
import type { HydratedIssueContext } from "../core/hydration";
import { batchOperationKey, criteriaForPageChange } from "../rovo/remediation";
import { loadIssueContextDetailed, type LoadIssueContextInput } from "./forgeContext";
import {
  previewIssueAcceptanceCriteria,
  syncIssueAcceptanceCriteria,
  type JiraWriterDeps,
} from "./jiraWriter";
import { createKvsBackend } from "./kvsBackend";
import { createRepositories } from "./repositories";
import { createEntityStore, type EntityStore } from "./store";

const MAX_BATCH_ISSUES = 25;

function defaultStore(cloudId: string): EntityStore {
  return createEntityStore({
    backend: createKvsBackend({
      client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
      beginsWith: WhereConditions.beginsWith,
    }),
    cloudId,
    clock: systemClock,
  });
}

function normalisePageSourceId(raw: string): { sourceId: string; pageId: string } | null {
  const trimmed = raw.trim();
  const match = /^(?:page:)?(\d+)$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const pageId = match[1]!;
  return { sourceId: `page:${pageId}`, pageId };
}

export async function listImpactedIssueKeys(
  store: EntityStore,
  pageId: string,
): Promise<string[]> {
  const repo = createRepositories(store);
  const edges = await repo.edges.listFrom(docEntityId(pageId));
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const edge of edges) {
    if (edge.type !== "documentsWorkItem" || edge.validTo !== undefined) {
      continue;
    }
    if (!edge.toId.startsWith("work:")) {
      continue;
    }
    const key = edge.toId.slice("work:".length).trim().toUpperCase();
    if (key.length === 0 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    keys.push(key);
    if (keys.length >= MAX_BATCH_ISSUES) {
      break;
    }
  }
  return keys;
}

export interface BatchSyncPreviewItem {
  issueKey: string;
  status: "ready" | "skipped";
  reason?: string;
  operationKey?: string;
  criteria?: string[];
  evidenceIds?: string[];
  preview?: string;
  diffMode?: "words" | "lines";
  diffSegments?: TextDiffSegment[];
}

export interface BatchSyncPreviewResult {
  ok: boolean;
  reason?: string;
  sourceId: string;
  checkedAt: string;
  items: BatchSyncPreviewItem[];
  suppressedCount: number;
}

export interface BatchSyncApplyResultItem {
  issueKey: string;
  ok: boolean;
  reason?: string;
  idempotent?: boolean;
}

export interface BatchSyncApplyResult {
  ok: boolean;
  reason?: string;
  sourceId: string;
  results: BatchSyncApplyResultItem[];
  updated: number;
  skipped: number;
  suppressedCount: number;
}

export interface BatchSyncInput {
  sourceId: string;
  cloudId: string;
  accountId: string | null;
  nowIso: string;
}

export interface BatchSyncDeps {
  store?: EntityStore;
  listKeys?: (pageId: string) => Promise<string[]>;
  hydrate?: (input: LoadIssueContextInput) => Promise<HydratedIssueContext>;
  readIssue?: JiraWriterDeps["readIssue"];
  updateIssue?: JiraWriterDeps["updateIssue"];
  clock?: Clock;
  ids?: IdFactory;
}

export async function previewBatchSync(
  input: BatchSyncInput,
  deps: BatchSyncDeps = {},
): Promise<BatchSyncPreviewResult> {
  const norm = normalisePageSourceId(input.sourceId);
  if (norm === null) {
    return {
      ok: false,
      reason: "INVALID_INPUT",
      sourceId: input.sourceId,
      checkedAt: input.nowIso,
      items: [],
      suppressedCount: 0,
    };
  }
  if (input.cloudId.length === 0) {
    return {
      ok: false,
      reason: "NO_CONTEXT",
      sourceId: norm.sourceId,
      checkedAt: input.nowIso,
      items: [],
      suppressedCount: 0,
    };
  }

  const store = deps.store ?? defaultStore(input.cloudId);
  let keys: string[] = [];
  try {
    keys = deps.listKeys
      ? await deps.listKeys(norm.pageId)
      : await listImpactedIssueKeys(store, norm.pageId);
  } catch {
    return {
      ok: false,
      reason: "STORAGE_UNAVAILABLE",
      sourceId: norm.sourceId,
      checkedAt: input.nowIso,
      items: [],
      suppressedCount: 0,
    };
  }

  const hydrate = deps.hydrate ?? loadIssueContextDetailed;
  const items: BatchSyncPreviewItem[] = [];
  let suppressedCount = 0;

  for (const rawKey of keys.slice(0, MAX_BATCH_ISSUES)) {
    const issueKey = rawKey.trim().toUpperCase();
    if (issueKey.length === 0) {
      continue;
    }
    let hydrated: HydratedIssueContext;
    try {
      hydrated = await hydrate({
        issueKey,
        cloudId: input.cloudId,
        accountId: input.accountId,
        nowIso: input.nowIso,
      });
    } catch {
      suppressedCount += 1;
      continue;
    }

    if (
      hydrated.response.issue === null ||
      hydrated.issue === null ||
      !hydrated.verifiedSourceIds.has(norm.sourceId)
    ) {
      suppressedCount += 1;
      continue;
    }

    if (hydrated.issue.statusCategory === "done") {
      items.push({ issueKey, status: "skipped", reason: "ISSUE_DONE" });
      continue;
    }

    const { criteria, evidenceIds } = criteriaForPageChange(hydrated.gaps, norm.sourceId);
    if (criteria.length === 0) {
      items.push({ issueKey, status: "skipped", reason: "NO_VERIFIED_CHANGE" });
      continue;
    }

    const operationKey = batchOperationKey(norm.sourceId, issueKey, criteria);
    const preview = await previewIssueAcceptanceCriteria(
      { issueKey, operationKey, criteria, evidenceIds },
      deps.readIssue ? { readIssue: deps.readIssue } : {},
    );
    if (!preview.ok) {
      items.push({
        issueKey,
        status: "skipped",
        reason: preview.reason ?? "READ_FAILED",
      });
      continue;
    }

    items.push({
      issueKey,
      status: "ready",
      operationKey,
      criteria,
      evidenceIds,
      ...(preview.preview === undefined ? {} : { preview: preview.preview }),
      ...(preview.diffMode === undefined ? {} : { diffMode: preview.diffMode }),
      ...(preview.diffSegments === undefined ? {} : { diffSegments: preview.diffSegments }),
    });
  }

  return {
    ok: true,
    sourceId: norm.sourceId,
    checkedAt: input.nowIso,
    items,
    suppressedCount,
  };
}

export async function applyBatchSync(
  input: BatchSyncInput & { approved: boolean; issueKeys?: readonly string[] },
  deps: BatchSyncDeps = {},
): Promise<BatchSyncApplyResult> {
  if (input.approved !== true) {
    return {
      ok: false,
      reason: "NOT_APPROVED",
      sourceId: input.sourceId,
      results: [],
      updated: 0,
      skipped: 0,
      suppressedCount: 0,
    };
  }
  const norm = normalisePageSourceId(input.sourceId);
  if (norm === null) {
    return {
      ok: false,
      reason: "INVALID_INPUT",
      sourceId: input.sourceId,
      results: [],
      updated: 0,
      skipped: 0,
      suppressedCount: 0,
    };
  }
  if (input.cloudId.length === 0) {
    return {
      ok: false,
      reason: "NO_CONTEXT",
      sourceId: norm.sourceId,
      results: [],
      updated: 0,
      skipped: 0,
      suppressedCount: 0,
    };
  }

  const store = deps.store ?? defaultStore(input.cloudId);
  const preview = await previewBatchSync(
    {
      sourceId: norm.sourceId,
      cloudId: input.cloudId,
      accountId: input.accountId,
      nowIso: input.nowIso,
    },
    { ...deps, store },
  );
  if (!preview.ok) {
    return {
      ok: false,
      reason: preview.reason ?? "READ_FAILED",
      sourceId: norm.sourceId,
      results: [],
      updated: 0,
      skipped: 0,
      suppressedCount: preview.suppressedCount,
    };
  }

  const filterKeys =
    input.issueKeys && input.issueKeys.length > 0
      ? new Set(input.issueKeys.map((k) => k.trim().toUpperCase()).filter((k) => k.length > 0))
      : null;

  const results: BatchSyncApplyResultItem[] = [];
  let updated = 0;
  let skipped = 0;

  for (const item of preview.items) {
    if (filterKeys !== null && !filterKeys.has(item.issueKey)) {
      continue;
    }
    if (
      item.status !== "ready" ||
      !item.operationKey ||
      !item.criteria ||
      !item.evidenceIds
    ) {
      skipped += 1;
      results.push({
        issueKey: item.issueKey,
        ok: false,
        reason: item.reason ?? "SKIPPED",
      });
      continue;
    }

    const res = await syncIssueAcceptanceCriteria(
      {
        issueKey: item.issueKey,
        operationKey: item.operationKey,
        approved: true,
        criteria: item.criteria,
        evidenceIds: item.evidenceIds,
        cloudId: input.cloudId,
        accountId: input.accountId,
        nowIso: input.nowIso,
      },
      {
        store,
        ...(deps.readIssue ? { readIssue: deps.readIssue } : {}),
        ...(deps.updateIssue ? { updateIssue: deps.updateIssue } : {}),
        ...(deps.clock ? { clock: deps.clock } : {}),
        ...(deps.ids ? { ids: deps.ids } : {}),
      },
    );
    if (res.ok) {
      updated += 1;
      results.push({
        issueKey: item.issueKey,
        ok: true,
        ...(res.idempotent ? { idempotent: true } : {}),
      });
    } else {
      skipped += 1;
      results.push({
        issueKey: item.issueKey,
        ok: false,
        reason: res.reason ?? "WRITE_FAILED",
      });
    }
  }

  try {
    await appendAudit(
      store,
      buildAuditRecord(
        {
          cloudId: input.cloudId,
          actor: "user",
          action: "remediation.batchSyncImpactedIssues",
          targetId: norm.sourceId,
        },
        deps.clock ?? systemClock,
        deps.ids ?? uuidIds,
      ),
    );
  } catch {
    // Best-effort audit row; individual writes already recorded their own audit rows.
  }

  return {
    ok: true,
    sourceId: norm.sourceId,
    results,
    updated,
    skipped,
    suppressedCount: preview.suppressedCount,
  };
}

/**
 * Typed repositories over the tenant-bound entity store (steps 2.2–2.6).
 *
 * Rules honoured here:
 * - Source writes are versioned: same hash means no new generation; a
 *   same-hash refresh of content facts (hasContent, bodyState, truncated,
 *   lastSeenAt) is still written (M-1), and an unchanged row is not written.
 * - Edges keep history: a re-observed valid edge is refreshed, a closed one is
 *   reopened with a new window, a missing one is closed with `validTo`.
 * - Gaps are superseded, never deleted (DATA_MODEL invariant 4).
 * - Signals are inserted once, by a content fingerprint, then updated in place.
 * - Impact reports are inserted once per signal (dedupe by id).
 */

import { applySourceVersion } from "../core/versioning";
import { applyEdgeObservation, edgePrefix } from "../core/graph";
import { POLICY_V1 } from "../core/policy";
import type {
  Assessment,
  ContextEntity,
  ContextGap,
  ImpactReport,
  Relationship,
  Signal,
  SourceRecord,
} from "../core/types";
import type { EntityStore } from "./store";
import type { HumanProfile } from "../core/humanContext";
import type { AuditRecord } from "../core/types";
import type { StoredSectionDocument } from "../core/adfDiff";

export interface SaveSourceResult {
  record: SourceRecord;
  /** True only when the content hash changed (new generation). */
  changed: boolean;
  /** True when the row was written without a hash change (M-1 refresh). */
  refreshed?: boolean;
}

export interface Repositories {
  sources: {
    save(incoming: SourceRecord): Promise<SaveSourceResult>;
    get(id: string): Promise<SourceRecord | null>;
  };
  entities: {
    save(entity: ContextEntity): Promise<void>;
  };
  edges: {
    save(edge: Relationship): Promise<Relationship>;
    listFrom(entityId: string): Promise<Relationship[]>;
    /** Every stored edge, capped. `truncated` means the cap was reached. */
    listAll(limit?: number): Promise<{ edges: Relationship[]; truncated: boolean }>;
  };
  gaps: {
    save(gap: ContextGap): Promise<void>;
    listByWorkItem(workItemId: string): Promise<ContextGap[]>;
    supersede(gapId: string, byGapId: string): Promise<void>;
    resolve(gapId: string, at: string): Promise<void>;
  };
  assessments: {
    save(assessment: Assessment): Promise<void>;
    get(workItemId: string): Promise<Assessment | null>;
  };
  signals: {
    putIfAbsent(signal: Signal): Promise<boolean>;
    save(signal: Signal): Promise<void>;
    get(id: string): Promise<Signal | null>;
  };
  profiles: {
    save(profile: HumanProfile): Promise<void>;
    get(accountId: string): Promise<HumanProfile | null>;
  };
  sections: {
    /** One stored section tree per source record. `null` skips the write. */
    save(document: StoredSectionDocument): Promise<void>;
    get(sourceId: string): Promise<StoredSectionDocument | null>;
  };
  retention: {
    listSignals(limit?: number): Promise<{ rows: Signal[]; truncated: boolean }>;
    removeSignal(id: string): Promise<void>;
    listImpacts(limit?: number): Promise<{ rows: ImpactReport[]; truncated: boolean }>;
    removeImpact(id: string): Promise<void>;
    listAudit(limit?: number): Promise<{ rows: AuditRecord[]; truncated: boolean }>;
    removeAudit(id: string): Promise<void>;
  };
  impacts: {
    save(report: ImpactReport): Promise<void>;
    /** Write once per report id. True when this call stored the row. */
    saveOnce(report: ImpactReport): Promise<boolean>;
    get(id: string): Promise<ImpactReport | null>;
    listByTrigger(triggerSourceId: string): Promise<ImpactReport[]>;
  };
}

export function createRepositories(store: EntityStore): Repositories {
  return {
    sources: {
      async save(incoming) {
        const existing = (await store.get<Record<string, unknown>>("ci-source", incoming.id)) as
          | SourceRecord
          | undefined;
        const result = applySourceVersion(existing ?? null, incoming);
        // M-1: a same-hash refresh still persists its content facts; only a
        // row with nothing new skips the write.
        if (!result.changed && !result.refreshed) {
          return { record: result.record, changed: false, refreshed: false };
        }
        await store.put("ci-source", incoming.id, result.record as unknown as Record<string, unknown>);
        return { record: result.record, changed: result.changed, refreshed: result.refreshed };
      },
      async get(id) {
        const row = await store.get<Record<string, unknown>>("ci-source", id);
        return (row as unknown as SourceRecord | undefined) ?? null;
      },
    },

    entities: {
      async save(entity) {
        await store.put("ci-entity", entity.id, entity as unknown as Record<string, unknown>);
      },
    },

    edges: {
      // L3: one lock-protected read-modify-write per edge. Two triggers that
      // observe the same link at once cannot close and reopen it apart.
      async save(edge) {
        const result = await store.updateWithRetry<Relationship>("ci-edge", edge.id, (existing) =>
          applyEdgeObservation(existing ?? null, edge),
        );
        return result.value ?? edge;
      },
      async listFrom(entityId) {
        const rows = await store.list<Record<string, unknown>>("ci-edge", edgePrefix(entityId), 200);
        return rows as unknown as Relationship[];
      },
      async listAll(limit = POLICY_V1.maxGraphEdgesRead) {
        const result = await store.listWithMeta<Record<string, unknown>>("ci-edge", "", limit);
        return {
          edges: result.rows as unknown as Relationship[],
          truncated: result.truncated,
        };
      },
    },

    gaps: {
      async save(gap) {
        await store.put("ci-gap", gap.id, gap as unknown as Record<string, unknown>);
      },
      async listByWorkItem(workItemId) {
        const rows = await store.list<Record<string, unknown>>("ci-gap", `gap:${workItemId}:`, 100);
        return rows as unknown as ContextGap[];
      },
      async supersede(gapId, byGapId) {
        await store.updateWithRetry<ContextGap>("ci-gap", gapId, (existing) => {
          if (existing === undefined || existing.supersededById !== undefined) {
            return null;
          }
          return { ...existing, supersededById: byGapId };
        });
      },
      async resolve(gapId, at) {
        await store.updateWithRetry<ContextGap>("ci-gap", gapId, (existing) => {
          if (existing === undefined || existing.resolvedAt !== undefined) {
            return null;
          }
          return { ...existing, resolvedAt: at };
        });
      },
    },

    assessments: {
      // L3: a panel request and a trigger can both assess one issue. The row
      // keeps every write, and the revision shows which came last.
      async save(assessment) {
        await store.updateWithRetry<Assessment>("ci-assessment", assessment.workItemId, () =>
          assessment,
        );
      },
      async get(workItemId) {
        const row = await store.get<Record<string, unknown>>("ci-assessment", workItemId);
        return (row as unknown as Assessment | undefined) ?? null;
      },
    },

    signals: {
      async putIfAbsent(signal) {
        return store.putIfAbsent(
          "ci-signal",
          signal.id,
          signal as unknown as Record<string, unknown>,
        );
      },
      async save(signal) {
        await store.put("ci-signal", signal.id, signal as unknown as Record<string, unknown>);
      },
      async get(id) {
        const row = await store.get<Record<string, unknown>>("ci-signal", id);
        return (row as unknown as Signal | undefined) ?? null;
      },
    },

    profiles: {
      async save(profile) { await store.put("ci-profile", profile.accountId, profile as unknown as Record<string, unknown>); },
      async get(accountId) { const row = await store.get<Record<string, unknown>>("ci-profile", accountId); return (row as unknown as HumanProfile | undefined) ?? null; },
    },
    sections: {
      // The section tree of a page can be large, so it lives in its own row and
      // the store shards it when it passes the safe size.
      async save(document) {
        await store.updateWithRetry<StoredSectionDocument>("ci-section", document.sourceId, () =>
          document,
        );
      },
      async get(sourceId) {
        const row = await store.get<Record<string, unknown>>("ci-section", sourceId);
        return (row as unknown as StoredSectionDocument | undefined) ?? null;
      },
    },
    retention: {
      async listSignals(limit = POLICY_V1.retentionBatchSize) { const r = await store.listWithMeta<Record<string, unknown>>("ci-signal", "", limit); return { rows: r.rows as unknown as Signal[], truncated: r.truncated }; },
      async removeSignal(id) { await store.remove("ci-signal", id); },
      async listImpacts(limit = POLICY_V1.retentionBatchSize) { const r = await store.listWithMeta<Record<string, unknown>>("ci-impact", "", limit); return { rows: r.rows as unknown as ImpactReport[], truncated: r.truncated }; },
      async removeImpact(id) { await store.remove("ci-impact", id); },
      async listAudit(limit = POLICY_V1.retentionBatchSize) { const r = await store.listWithMeta<Record<string, unknown>>("ci-audit", "", limit); return { rows: r.rows as unknown as AuditRecord[], truncated: r.truncated }; },
      async removeAudit(id) { await store.remove("ci-audit", id); },
    },
    impacts: {
      async save(report) {
        await store.updateWithRetry<ImpactReport>("ci-impact", report.id, () => report);
      },
      async saveOnce(report) {
        return store.putIfAbsent(
          "ci-impact",
          report.id,
          report as unknown as Record<string, unknown>,
        );
      },
      async get(id) {
        const row = await store.get<Record<string, unknown>>("ci-impact", id);
        return (row as unknown as ImpactReport | undefined) ?? null;
      },
      async listByTrigger(triggerSourceId) {
        const rows = await store.list<Record<string, unknown>>(
          "ci-impact",
          `${triggerSourceId}:`,
          POLICY_V1.maxSignalsPerRead,
        );
        return rows as unknown as ImpactReport[];
      },
    },
  };
}

/**
 * Append-only audit rows (P10, test K9).
 *
 * There is no update path and no delete path in this module. A duplicate id is a
 * bug, so it throws instead of overwriting history. Retention is enforced by the
 * sweep, not here.
 */

import type { AuditActor, AuditRecord } from "./types";
import type { Clock, IdFactory } from "./hooks";

export interface AuditInput {
  cloudId: string;
  actor: AuditActor;
  action: string;
  targetId: string;
}

export function buildAuditRecord(
  input: AuditInput,
  clock: Clock,
  ids: IdFactory,
): AuditRecord {
  if (input.cloudId.length === 0) {
    throw new Error("audit record needs a cloudId");
  }
  return {
    id: ids.next("aud"),
    cloudId: input.cloudId,
    actor: input.actor,
    action: input.action.slice(0, 100),
    targetId: input.targetId.slice(0, 200),
    at: clock.nowIso(),
  };
}

export interface AuditAppendTarget {
  putIfAbsent(
    type: "ci-audit",
    key: string,
    value: Record<string, unknown>,
  ): Promise<boolean>;
}

/** Append one row. Throws if the id already exists: history is immutable. */
export async function appendAudit(
  store: AuditAppendTarget,
  record: AuditRecord,
): Promise<void> {
  const wrote = await store.putIfAbsent(
    "ci-audit",
    record.id,
    record as unknown as Record<string, unknown>,
  );
  if (!wrote) {
    throw new Error(`audit id already exists: ${record.id}`);
  }
}

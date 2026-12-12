/**
 * Dead-letter queue for trigger events (L3).
 *
 * A trigger can fail for a transient reason: a read timed out, a write to the
 * Key-Value Store was rejected, an invocation was cut short. The event must not
 * be lost, and a lost event must not look like a processed one.
 *
 * Rules:
 * - One row per (source, product, event type, reason). A repeated failure of the
 *   same kind increments the counter instead of adding a row.
 * - `nextAttemptAt` follows exponential backoff with jitter, so a burst of
 *   failures does not retry in lockstep.
 * - `attempts` stops at `POLICY_V1.deadLetterMaxAttempts`: then the row becomes
 *   `exhausted` and the scheduled sweep leaves it alone. A human can see it.
 * - The row holds ids and codes only. Never a title, never an excerpt, never
 *   event payload text (P5).
 */

import { POLICY_V1 } from "../core/policy";
import { sha256Hex } from "../core/sha256";
import { backoffDelay, type EntityStore } from "./store";

export type DlqStatus = "pending" | "exhausted" | "resolved";

export interface DeadLetterEntry {
  id: string;
  cloudId: string;
  /** Source record id, for example `jira:PROJ-1`. */
  sourceRef: string;
  sourceId: string;
  product: "jira" | "confluence";
  eventType: string;
  /** Closed error code. Never a message body. */
  reason: string;
  attempts: number;
  firstFailedAt: string;
  lastFailedAt: string;
  nextAttemptAt: string;
  status: DlqStatus;
}

export interface DeadLetterInput {
  sourceRef: string;
  sourceId: string;
  product: "jira" | "confluence";
  eventType: string;
  reason: string;
  now: string;
}

/** Stable id: the same failure of the same kind reuses one row. */
export function dlqIdFor(input: Omit<DeadLetterInput, "now">): string {
  const key = [
    input.product,
    input.sourceRef,
    input.eventType,
    input.reason,
  ].join("|");
  return `dlq:${sha256Hex(key).slice(0, 16)}`;
}

/** Delay before attempt `attempts + 1`. */
export function retryDelayMs(attempts: number, random: () => number): number {
  return backoffDelay(attempts, POLICY_V1.dlqBaseDelayMs, POLICY_V1.dlqMaxDelayMs, random);
}

export interface SweepResult {
  retried: number;
  resolved: number;
  failed: number;
  exhausted: number;
  truncated: boolean;
}

export interface Dlq {
  enqueue(input: DeadLetterInput): Promise<DeadLetterEntry>;
  get(id: string): Promise<DeadLetterEntry | null>;
  list(limit?: number): Promise<{ rows: DeadLetterEntry[]; truncated: boolean }>;
  /** Rows whose `nextAttemptAt` is due, oldest first. */
  listDue(now: string, limit?: number): Promise<{ rows: DeadLetterEntry[]; truncated: boolean }>;
  markResolved(id: string, now: string): Promise<DeadLetterEntry | null>;
  /**
   * Retry every due row once. `reprocess` returns true when the work is done.
   * A false result or a thrown error counts as one more attempt.
   */
  sweep(
    now: string,
    reprocess: (entry: DeadLetterEntry) => Promise<boolean>,
    limit?: number,
  ): Promise<SweepResult>;
}

export interface DlqOptions {
  store: EntityStore;
  /** Injectable jitter source in [0, 1). Defaults to Math.random. */
  random?: () => number;
}

export function createDlq(options: DlqOptions): Dlq {
  const { store } = options;
  const random = options.random ?? Math.random;
  const cloudId = store.cloudId;

  async function get(id: string): Promise<DeadLetterEntry | null> {
    const row = await store.get<Record<string, unknown>>("ci-dlq", id);
    return (row as unknown as DeadLetterEntry | undefined) ?? null;
  }

  async function list(limit: number = POLICY_V1.dlqBatchSize) {
    const result = await store.listWithMeta<Record<string, unknown>>("ci-dlq", "", limit);
    return {
      rows: result.rows as unknown as DeadLetterEntry[],
      truncated: result.truncated,
    };
  }

  async function listDue(now: string, limit: number = POLICY_V1.dlqBatchSize) {
    const all = await list(limit);
    const rows = all.rows
      .filter((row) => row.status === "pending" && row.nextAttemptAt <= now)
      .sort((a, b) => (a.nextAttemptAt < b.nextAttemptAt ? -1 : 1));
    return { rows, truncated: all.truncated };
  }

  async function markResolved(id: string, now: string): Promise<DeadLetterEntry | null> {
    const result = await store.updateWithRetry<DeadLetterEntry>("ci-dlq", id, (current) =>
      current === undefined
        ? null
        : { ...current, status: "resolved", nextAttemptAt: now },
    );
    return result.value;
  }

  return {
    async enqueue(input) {
      const id = dlqIdFor(input);
      const result = await store.updateWithRetry<DeadLetterEntry>(
        "ci-dlq",
        id,
        (current) => {
          const attempts = (current?.attempts ?? 0) + 1;
          const exhausted = attempts >= POLICY_V1.deadLetterMaxAttempts;
          const delay = retryDelayMs(attempts, random);
          return {
            id,
            cloudId,
            sourceRef: input.sourceRef,
            sourceId: input.sourceId,
            product: input.product,
            eventType: input.eventType,
            reason: input.reason,
            attempts,
            firstFailedAt: current?.firstFailedAt ?? input.now,
            lastFailedAt: input.now,
            nextAttemptAt: new Date(Date.parse(input.now) + delay).toISOString(),
            status: exhausted ? "exhausted" : "pending",
          } satisfies DeadLetterEntry;
        },
      );
      if (result.value === null) {
        throw new Error("dlq enqueue wrote nothing");
      }
      return result.value;
    },

    get,
    list,
    listDue,

    markResolved,

    async sweep(now, reprocess, limit = POLICY_V1.dlqBatchSize) {
      const due = await listDue(now, limit);
      const result: SweepResult = {
        retried: 0,
        resolved: 0,
        failed: 0,
        exhausted: 0,
        truncated: due.truncated,
      };
      for (const entry of due.rows) {
        result.retried += 1;
        let ok = false;
        try {
          ok = await reprocess(entry);
        } catch {
          ok = false;
        }
        if (ok) {
          await markResolved(entry.id, now);
          result.resolved += 1;
          continue;
        }
        // Count the attempt on the row we read inside the lock, not on the
        // snapshot from `listDue`: a parallel enqueue must not be overwritten.
        const updated = await store.updateWithRetry<DeadLetterEntry>(
          "ci-dlq",
          entry.id,
          (current) => {
            const base = current ?? entry;
            const attempts = base.attempts + 1;
            const exhausted = attempts >= POLICY_V1.deadLetterMaxAttempts;
            return {
              ...base,
              attempts,
              lastFailedAt: now,
              nextAttemptAt: new Date(
                Date.parse(now) + retryDelayMs(attempts, random),
              ).toISOString(),
              status: exhausted ? "exhausted" : "pending",
            };
          },
        );
        if (updated.value?.status === "exhausted") {
          result.exhausted += 1;
        } else {
          result.failed += 1;
        }
      }
      return result;
    },
  };
}

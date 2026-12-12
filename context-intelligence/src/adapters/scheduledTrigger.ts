/**
 * Scheduled sweep (L3): dead-letter retry plus retention.
 *
 * The sweep is the only place that retries failed trigger work. It is bounded,
 * idempotent and coded: a re-run after a crash does the same work again without
 * duplicating a row.
 *
 * Pure orchestration. The Forge wiring lives in `src/events/sweep.ts`, so this
 * file is testable without `@forge/api`.
 */

import { POLICY_V1 } from "../core/policy";
import { CONFLUENCE_EVENT_TYPES, JIRA_EVENT_TYPES } from "../core/events";
import { createDlq, type DeadLetterEntry, type Dlq, type SweepResult } from "./dlq";
import { runRetention, type RetentionResult } from "./retention";
import type { Repositories } from "./repositories";
import type { EntityStore } from "./store";

export interface ScheduledSweepDeps {
  store: EntityStore;
  repos: Repositories;
  now: string;
  /**
   * Re-runs one failed event. True when the work is now done: the row becomes
   * `resolved`. False or a thrown error counts as one more attempt.
   */
  reprocess: (entry: DeadLetterEntry) => Promise<boolean>;
  /** Run the retention purge too. Defaults to true. */
  retention?: boolean;
  /** Injectable for tests. */
  dlq?: Dlq;
  random?: () => number;
}

export interface ScheduledSweepReport {
  dlq: SweepResult | null;
  retention: RetentionResult | null;
  cloudId: string;
  ranAt: string;
}

export async function runScheduledSweep(
  deps: ScheduledSweepDeps,
): Promise<ScheduledSweepReport> {
  const dlq =
    deps.dlq ??
    createDlq({
      store: deps.store,
      ...(deps.random === undefined ? {} : { random: deps.random }),
    });

  let dlqResult: SweepResult | null = null;
  try {
    dlqResult = await dlq.sweep(deps.now, deps.reprocess, POLICY_V1.dlqBatchSize);
  } catch {
    // A storage failure in the queue must not stop retention.
    dlqResult = null;
  }

  let retentionResult: RetentionResult | null = null;
  if (deps.retention !== false) {
    try {
      retentionResult = await runRetention(deps.repos, deps.now);
    } catch {
      retentionResult = null;
    }
  }

  return {
    dlq: dlqResult,
    retention: retentionResult,
    cloudId: deps.store.cloudId,
    ranAt: deps.now,
  };
}

/**
 * Re-read event for one dead-letter entry. The payload supplies an id only; the
 * pipeline reads the source again as the app.
 *
 * The original event name is kept when it is still a read event, so a retry
 * produces the same signal id as the attempt that failed (no second impact and
 * no second audit row). A delete event is replayed as an update: a deleted
 * source cannot be read, and replaying the delete would mint a new hash each
 * time.
 */
export function reprocessEventFor(entry: DeadLetterEntry, cloudId: string): unknown {
  const jiraTypes = new Set<string>(JIRA_EVENT_TYPES);
  const confluenceTypes = new Set<string>(CONFLUENCE_EVENT_TYPES);
  const isReadEvent =
    (entry.product === "jira" && jiraTypes.has(entry.eventType) && !entry.eventType.endsWith(":deleted:issue")) ||
    (entry.product === "confluence" && confluenceTypes.has(entry.eventType));

  if (entry.product === "jira") {
    return {
      eventType: isReadEvent ? entry.eventType : "avi:jira:updated:issue",
      cloudId,
      issue: { key: entry.sourceId },
    };
  }
  return {
    eventType: isReadEvent ? entry.eventType : "avi:confluence:updated:page",
    cloudId,
    // Documented payload shape: `content.id` (the parser also accepts `page.id`).
    content: { id: entry.sourceId, type: "page" },
  };
}

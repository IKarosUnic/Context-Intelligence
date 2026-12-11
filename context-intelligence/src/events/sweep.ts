/**
 * Scheduled trigger entry point (L3).
 *
 * Runs one bounded sweep: retry due dead letters, then enforce retention.
 * Never throws; a failure is a coded report so the platform does not retry a
 * sweep that already did its part.
 */

import kvs, { WhereConditions } from "@forge/kvs";
import { cloudIdFromContext } from "../core/events";
import { createEntityStore } from "../adapters/store";
import { createKvsBackend } from "../adapters/kvsBackend";
import { createRepositories } from "../adapters/repositories";
import { createDlq, type DeadLetterEntry } from "../adapters/dlq";
import {
  reprocessEventFor,
  runScheduledSweep,
  type ScheduledSweepReport,
} from "../adapters/scheduledTrigger";
import { handleProductEvent } from "../adapters/forgeTrigger";
import { POLICY_V1 } from "../core/policy";

export interface SweepRejection {
  status: "rejected" | "failed";
  reason: string;
}

export type SweepOutcome = ScheduledSweepReport | SweepRejection;

function readCloudId(context: unknown): string | null {
  if (context === null || typeof context !== "object") {
    return null;
  }
  const record = context as Record<string, unknown>;
  return (
    cloudIdFromContext(record.cloudId) ??
    cloudIdFromContext(record.installContext) ??
    cloudIdFromContext(record.installation)
  );
}

export async function handleScheduledSweep(context: unknown): Promise<SweepOutcome> {
  const cloudId = readCloudId(context);
  if (cloudId === null) {
    return { status: "rejected", reason: "NO_INSTALL_CONTEXT" };
  }
  const now = new Date().toISOString();
  try {
    const store = createEntityStore({
      backend: createKvsBackend({
        client: kvs as unknown as Parameters<typeof createKvsBackend>[0]["client"],
        beginsWith: WhereConditions.beginsWith,
      }),
      cloudId,
      clock: { nowIso: () => new Date().toISOString() },
    });
    const repos = createRepositories(store);
    const dlq = createDlq({ store });

    return await runScheduledSweep({
      store,
      repos,
      now,
      dlq,
      reprocess: async (entry: DeadLetterEntry) => {
        // The stored row holds an id and a product only, never the event text:
        // the re-run reads the source again as the app.
        const outcome = await handleProductEvent(
          entry.product,
          reprocessEventFor(entry, cloudId),
          { cloudId },
        );
        return outcome.status === "processed" || outcome.status === "duplicate";
      },
    });
  } catch {
    return { status: "failed", reason: "SWEEP_FAILED" };
  }
}

export const handler = async (context: unknown): Promise<SweepOutcome> => {
  try {
    return await handleScheduledSweep(context);
  } catch {
    return { status: "failed", reason: "SWEEP_FAILED" };
  }
};

export const SWEEP_INTERVAL = "hour" as const;

/** Bounds the sweep relies on, exported so the manifest comment stays true. */
export const SWEEP_BOUNDS = {
  dlqBatchSize: POLICY_V1.dlqBatchSize,
  deadLetterMaxAttempts: POLICY_V1.deadLetterMaxAttempts,
} as const;

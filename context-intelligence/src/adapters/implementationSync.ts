/**
 * P3+: Tenant-isolated storage for post-code implementation sync proposals.
 *
 * External agents (FreeBuff, Cursor, Antigravity) propose Jira/Confluence
 * updates via `propose-implementation-sync`. Nothing is written to Jira or
 * Confluence here; proposals sit in `storage:app` until the user approves or
 * dismisses them in `jira:issuePanel`.
 */

import kvs, { WhereConditions } from "@forge/kvs";
import type { ImplementationSyncProposal } from "../core/impact";
import { systemClock } from "../core/hooks";
import { createKvsBackend } from "./kvsBackend";
import { createEntityStore, type EntityStore } from "./store";

const MAX_PROPOSALS_PER_ISSUE = 5;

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

function proposalRowKey(issueKey: string): string {
  return `issue:${issueKey.trim().toUpperCase()}`;
}

export async function saveImplementationSyncProposal(
  cloudId: string,
  proposal: ImplementationSyncProposal,
  store?: EntityStore,
): Promise<{ ok: boolean }> {
  if (cloudId.length === 0) {
    return { ok: false };
  }
  const targetStore = store ?? defaultStore(cloudId);
  const key = proposalRowKey(proposal.issueKey);
  try {
    await targetStore.updateWithRetry<{ cloudId: string; proposals: ImplementationSyncProposal[] }>(
      "ci-sync",
      key,
      (existing) => {
        const current = Array.isArray(existing?.proposals) ? existing.proposals : [];
        const filtered = current.filter((p) => p.proposalId !== proposal.proposalId);
        const next = [proposal, ...filtered].slice(0, MAX_PROPOSALS_PER_ISSUE);
        return { cloudId, proposals: next };
      },
    );
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function loadImplementationSyncProposals(
  cloudId: string,
  issueKey: string,
  store?: EntityStore,
): Promise<ImplementationSyncProposal[]> {
  if (cloudId.length === 0 || issueKey.trim().length === 0) {
    return [];
  }
  const targetStore = store ?? defaultStore(cloudId);
  try {
    const row = await targetStore.get<{ proposals?: unknown }>(
      "ci-sync",
      proposalRowKey(issueKey),
    );
    if (!row || !Array.isArray(row.proposals)) {
      return [];
    }
    return row.proposals.filter(
      (p): p is ImplementationSyncProposal =>
        p !== null &&
        typeof p === "object" &&
        typeof (p as { proposalId?: unknown }).proposalId === "string" &&
        typeof (p as { issueKey?: unknown }).issueKey === "string",
    );
  } catch {
    return [];
  }
}

export async function dismissImplementationSyncProposal(
  cloudId: string,
  issueKey: string,
  proposalId: string,
  store?: EntityStore,
): Promise<{ ok: boolean }> {
  if (cloudId.length === 0 || issueKey.trim().length === 0 || proposalId.trim().length === 0) {
    return { ok: false };
  }
  const targetStore = store ?? defaultStore(cloudId);
  try {
    await targetStore.updateWithRetry<{ cloudId: string; proposals: ImplementationSyncProposal[] }>(
      "ci-sync",
      proposalRowKey(issueKey),
      (existing) => {
        const current = Array.isArray(existing?.proposals) ? existing.proposals : [];
        const next = current.filter((p) => p.proposalId !== proposalId);
        return { cloudId, proposals: next };
      },
    );
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

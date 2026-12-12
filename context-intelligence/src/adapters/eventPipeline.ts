/**
 * Trigger pipeline (step 2.6, parts A, C and E).
 *
 * One entry point handles both products. Forge only supplies the event; this
 * module decides what is true:
 *
 * 1. Validate the event against the installation in the function context.
 * 2. Read the source again as the app, with no text (P5). The payload is never
 *    used as proof of content or of access.
 * 3. Fingerprint the content, insert one signal by that fingerprint, and stop if
 *    it already exists. A replay or a delayed copy of the same content is a
 *    no-op.
 * 4. Rebuild the edges for the changed source.
 * 5. Plan and store the impact: which work items are affected, which document
 *    gaps appear, which are resolved.
 *
 * Every stage is bounded. Any thrown error marks the signal failed and writes no
 * impact; nothing claims success.
 */

import {
  idempotencyKeyFor,
  isPayloadWithinLimit,
  parseTriggerEvent,
  signalIdFor,
  type TriggerEventType,
} from "../core/events";
import {
  ingestConfluencePage,
  ingestJiraIssue,
  linkedPageRecord,
  type IngestContext,
  type IssueIngest,
} from "../core/ingest";
import { buildGraph, closeUnobservedEdges } from "../core/graph";
import {
  affectedWorkItemIds,
  planImpact,
  startEntityIdFor,
  walkAffected,
} from "../core/propagation";
import { POLICY_V1 } from "../core/policy";
import { sha256Hex } from "../core/sha256";
import {
  diffSectionDocuments,
  sectionDocumentId,
  sectionsFromXhtml,
  type StoredSectionDocument,
} from "../core/adfDiff";
import { requirementChangeGap } from "../core/rules";
import { appendAudit, buildAuditRecord } from "../core/audit";
import type { Clock, IdFactory } from "../core/hooks";
import type { ReadOutcome } from "../core/authz";
import type { ContextGap, ImpactReport, Signal, SourceRecord } from "../core/types";
import type { Repositories } from "./repositories";
import type { EntityStore } from "./store";
import type { Dlq } from "./dlq";

export interface SourceRead {
  outcome: ReadOutcome;
  body?: unknown;
}

export interface PipelineDeps {
  cloudId: string;
  store: EntityStore;
  repos: Repositories;
  /** Read as the app. Must not return text that is stored (P5). */
  readIssue(sourceId: string): Promise<SourceRead>;
  readPage(sourceId: string): Promise<SourceRead>;
  /** Site base URL for links. Null means links are not built. */
  siteUrl: string | null;
  now: string;
  clock?: Clock;
  ids?: IdFactory;
  /**
   * L3: a transient failure is also queued for the scheduled sweep. The queue
   * holds ids and codes only, and a queue failure never hides the coded result.
   */
  dlq?: Dlq;
}

export type PipelineStatus = "processed" | "duplicate" | "rejected" | "failed";

export interface PipelineOutcome {
  status: PipelineStatus;
  eventType: TriggerEventType | null;
  sourceId: string | null;
  signalId: string | null;
  impactId: string | null;
  /** Reason code only. No payload text and no title. */
  reason: string | null;
  gapsCreated: number;
  gapsResolved: number;
  attempts: number;
}

function outcome(partial: Partial<PipelineOutcome> & { status: PipelineStatus }): PipelineOutcome {
  return {
    eventType: null,
    sourceId: null,
    signalId: null,
    impactId: null,
    reason: null,
    gapsCreated: 0,
    gapsResolved: 0,
    attempts: 0,
    ...partial,
  };
}

function ingestContext(deps: PipelineDeps, fetchedAt: string): IngestContext {
  return {
    cloudId: deps.cloudId,
    siteUrl: deps.siteUrl ?? "https://example.invalid",
    fetchedAt,
    actor: "app",
    accountId: null,
  };
}

function readFailureCode(readOutcome: ReadOutcome): string {
  if (readOutcome === "forbidden") {
    return "READ_FORBIDDEN";
  }
  if (readOutcome === "notFound") {
    return "READ_NOT_FOUND";
  }
  return "READ_UNAVAILABLE";
}

/**
 * A deleted source: keep its rows, close the text, mark it deleted.
 * No read is attempted: the resource no longer exists.
 * Reached only from `avi:jira:deleted:issue`; Confluence page deletion has no
 * trigger, because it needs write:confluence-content.
 */
function deletedRecord(
  previous: SourceRecord | null,
  input: { sourceRef: string; sourceId: string; product: "jira" | "confluence" },
  deps: PipelineDeps,
): SourceRecord {
  const base: SourceRecord =
    previous !== null
      ? previous
      : {
          id: input.sourceRef,
          cloudId: deps.cloudId,
          kind: input.product === "jira" ? "jiraIssue" : "confluencePage",
          sourceId: input.sourceId,
          url: deps.siteUrl === null ? "" : `${deps.siteUrl}/deleted/${input.sourceId}`,
          title: null,
          excerpt: null,
          contentHash: sha256Hex(`deleted:${input.sourceRef}`),
          snapshotVersion: null,
          sourceUpdatedAt: deps.now,
          ingestedAt: deps.now,
          lastSeenAt: deps.now,
          bodyState: "unreadable",
          textOwnerAccountId: null,
          statusCategory: null,
          assigneeAccountId: null,
          deleted: false,
          truncated: false,
        };

  return {
    ...base,
    deleted: true,
    bodyState: "unreadable",
    title: null,
    excerpt: null,
    textOwnerAccountId: null,
    lastSeenAt: deps.now,
    contentHash: previous === null ? base.contentHash : sha256Hex(`deleted:${previous.contentHash}`),
  };
}

/** Storage-format body of a Confluence page payload, or null when absent. */
function storageBodyOf(body: unknown): string | null {
  if (body === null || typeof body !== "object") {
    return null;
  }
  const container = (body as { body?: unknown }).body;
  if (container === null || typeof container !== "object") {
    return null;
  }
  const storage = (container as { storage?: unknown }).storage;
  if (storage === null || typeof storage !== "object") {
    return null;
  }
  const value = (storage as { value?: unknown }).value;
  return typeof value === "string" ? value : null;
}

/**
 * L5: structural section diff for a changed page.
 *
 * The tree of the new body is stored, the previous tree is read, and only a
 * real content change is diffed. A `requirementChanged` section becomes a gap
 * for every work item the propagation reached, with block-hash evidence.
 * The first read stores the tree and produces no gap: nothing was compared yet.
 */
async function refreshPageSections(
  deps: PipelineDeps,
  page: SourceRecord,
  body: string | null,
  workItems: ReadonlyMap<string, SourceRecord>,
): Promise<ContextGap[]> {
  if (page.kind !== "confluencePage" || page.deleted || page.bodyState !== "present") {
    return [];
  }
  if (body === null) {
    return [];
  }
  const next = sectionsFromXhtml(body);
  if (next.sections.length === 0) {
    return [];
  }
  const previous = await deps.repos.sections.get(page.id);
  const stored: StoredSectionDocument = {
    id: sectionDocumentId(page.id),
    cloudId: deps.cloudId,
    sourceId: page.id,
    contentHash: page.contentHash,
    sections: next.sections,
    truncated: next.truncated,
    builtAt: deps.now,
  };
  await deps.repos.sections.save(stored);

  if (previous === null || previous.contentHash === page.contentHash) {
    return [];
  }
  const diff = diffSectionDocuments(
    { sections: previous.sections, truncated: previous.truncated },
    next,
    page.id,
  );
  const gaps: ContextGap[] = [];
  for (const workItem of workItems.values()) {
    for (const change of diff.changes) {
      const gap = requirementChangeGap(workItem, change, deps.now);
      if (gap !== null) {
        gaps.push(gap);
      }
    }
  }
  return gaps;
}

/** Queue one failed event for retry. Best effort: the signal row is the record. */
async function enqueueDeadLetter(
  deps: PipelineDeps,
  event: { product: "jira" | "confluence"; sourceId: string; sourceRef: string; eventType: string },
  reason: string,
): Promise<void> {
  if (deps.dlq === undefined) {
    return;
  }
  try {
    await deps.dlq.enqueue({
      sourceRef: event.sourceRef,
      sourceId: event.sourceId,
      product: event.product,
      eventType: event.eventType,
      reason,
      now: deps.now,
    });
  } catch {
    // Storage refused the row. The failure signal still carries the code.
  }
}

async function saveFailureSignal(
  deps: PipelineDeps,
  signalId: string,
  input: { sourceRef: string; sourceId: string; signalType: Signal["signalType"] },
  reason: string,
): Promise<number> {
  // L5: the attempt counter moves under the store lock. Two deliveries that
  // fail together must count two attempts, not overwrite each other with one.
  const result = await deps.store.updateWithRetry<Signal>("ci-signal", signalId, (current) => {
    const attempts = (current?.attempts ?? 0) + 1;
    return {
      id: signalId,
      cloudId: deps.cloudId,
      idempotencyKey:
        current?.idempotencyKey ?? `${deps.cloudId}:${input.sourceRef}:${reason}`,
      sourceId: input.sourceId,
      signalType: input.signalType,
      payloadSummary: `event:${input.signalType}`,
      receivedAt: current?.receivedAt ?? deps.now,
      status: attempts >= POLICY_V1.deadLetterMaxAttempts ? "failedDeadLetter" : "pending",
      attempts,
      lastErrorCode: reason,
    };
  });
  return result.value?.attempts ?? 1;
}

/**
 * Rebuild the edges that leave one work item, and close the missing ones.
 * A page the issue links to is a node even when the app has not read it: the
 * relationship comes from the issue, not from the page.
 */
async function refreshIssueEdges(
  deps: PipelineDeps,
  issue: SourceRecord,
  links: IssueIngest["links"],
  pageRefs: IssueIngest["pageRefs"],
): Promise<void> {
  const workId = startEntityIdFor(issue);
  const placeholders: SourceRecord[] = pageRefs.map((ref) =>
    linkedPageRecord(ref.pageId, ref.url, deps.cloudId, deps.now),
  );
  const graph = buildGraph(
    { issue, pages: placeholders, links, observedAt: deps.now },
    deps.cloudId,
  );
  const observed = new Set(graph.edges.map((edge) => edge.id));
  const existing = await deps.repos.edges.listFrom(workId);
  for (const closed of closeUnobservedEdges(existing, observed, deps.now)) {
    await deps.repos.edges.save(closed);
  }
  for (const edge of graph.edges) {
    await deps.repos.edges.save(edge);
  }
}

/**
 * Handle one trigger event. Never throws: the caller needs a typed outcome.
 */
export async function processEvent(rawEvent: unknown, deps: PipelineDeps): Promise<PipelineOutcome> {
  if (!isPayloadWithinLimit(rawEvent)) {
    return outcome({ status: "rejected", reason: "PAYLOAD_TOO_LARGE" });
  }

  const parsed = parseTriggerEvent(rawEvent, deps.cloudId);
  if (!parsed.ok) {
    return outcome({ status: "rejected", reason: parsed.reason });
  }
  const event = parsed.event;
  const base = { eventType: event.eventType, sourceId: event.sourceId };
  /** L5: the content signal inserted by this attempt, if any. */
  let reservedSignalId: string | null = null;

  try {
    const previous = await deps.repos.sources.get(event.sourceRef);
    let record: SourceRecord;
    let links: IssueIngest["links"] = [];
    let pageRefs: IssueIngest["pageRefs"] = [];
    /** Storage-format body of a Confluence page read in this invocation. */
    let pageBody: string | null = null;

    if (event.deleted) {
      // Only a Jira issue delete event sets this flag.
      record = deletedRecord(previous, event, deps);
    } else {
      const read =
        event.product === "jira"
          ? await deps.readIssue(event.sourceId)
          : await deps.readPage(event.sourceId);

      if (read.outcome !== "ok") {
        const reason = readFailureCode(read.outcome);
        const signalId = signalIdFor(
          `${event.product}:${event.sourceId}:unavailable:${event.eventType}`,
        );
        const attempts = await saveFailureSignal(
          deps,
          signalId,
          { sourceRef: event.sourceRef, sourceId: event.sourceId, signalType: event.signalType },
          reason,
        );
        await enqueueDeadLetter(deps, event, reason);
        return outcome({ ...base, status: "failed", signalId, reason, attempts });
      }

      const context = ingestContext(deps, deps.now);
      if (event.product === "jira") {
        const ingest = ingestJiraIssue({ issue: read.body }, context);
        if (ingest === null) {
          return outcome({ ...base, status: "rejected", reason: "INVALID_PAYLOAD" });
        }
        record = ingest.record;
        links = ingest.links;
        pageRefs = ingest.pageRefs;
      } else {
        const ingest = ingestConfluencePage(read.body, context);
        if (ingest === null) {
          return outcome({ ...base, status: "rejected", reason: "INVALID_PAYLOAD" });
        }
        record = ingest.record;
        pageBody = storageBodyOf(read.body);
      }
    }

    const idempotencyKey = idempotencyKeyFor({
      product: event.product,
      sourceId: event.sourceId,
      contentHash: record.contentHash,
      eventType: event.eventType,
    });
    const signalId = signalIdFor(idempotencyKey);
    const signal: Signal = {
      id: signalId,
      cloudId: deps.cloudId,
      idempotencyKey,
      sourceId: event.sourceId,
      signalType: event.signalType,
      payloadSummary: `event:${event.signalType}`,
      receivedAt: deps.now,
      status: "pending",
      attempts: 0,
    };
    const inserted = await deps.repos.signals.putIfAbsent(signal);
    if (!inserted) {
      // L5: a row left by a failed attempt is unfinished work, not a replay.
      // A processed row (or a row still in flight) is a duplicate; only a row
      // that this pipeline marked with an error code is resumed, under the
      // same signal id, so no impact, gap or audit row is minted twice.
      const existing = await deps.repos.signals.get(signalId);
      const resumable =
        existing !== null &&
        existing.status !== "processed" &&
        existing.lastErrorCode !== undefined;
      if (!resumable) {
        return outcome({ ...base, status: "duplicate", signalId });
      }
    }
    reservedSignalId = signalId;

    const savedSource = await deps.repos.sources.save(record);
    record = savedSource.record;

    if (event.product === "jira") {
      await refreshIssueEdges(deps, record, links, pageRefs);
    }

    const edgeScan = await deps.repos.edges.listAll();
    const edges = edgeScan.edges;

    const walk =
      event.product === "confluence" ? walkAffected(edges, startEntityIdFor(record)) : null;

    const workItemIds = new Set<string>();
    if (event.product === "jira") {
      workItemIds.add(record.id);
    }
    if (walk !== null) {
      for (const key of affectedWorkItemIds(walk)) {
        workItemIds.add(`jira:${key}`);
      }
    }

    const workItems = new Map<string, SourceRecord>();
    const existingGaps = new Map<string, ContextGap[]>();
    for (const id of workItemIds) {
      const item = id === record.id ? record : await deps.repos.sources.get(id);
      if (item === null) {
        continue;
      }
      workItems.set(id, item);
      existingGaps.set(id, await deps.repos.gaps.listByWorkItem(id));
    }

    // Documents in play: the changed page, plus any page already linked to an
    // affected work item (a Jira-side change must recheck its own links).
    const documents = new Map<string, SourceRecord>();
    if (record.kind === "confluencePage") {
      documents.set(record.id, record);
    }
    for (const id of workItems.keys()) {
      const workId = `work:${id.slice("jira:".length)}`;
      for (const edge of edges) {
        if (edge.validTo !== undefined || edge.toId !== workId) {
          continue;
        }
        if (edge.type !== "documentsWorkItem" || documents.has(edge.evidenceSourceId)) {
          continue;
        }
        const doc = await deps.repos.sources.get(edge.evidenceSourceId);
        if (doc !== null) {
          documents.set(doc.id, doc);
        }
      }
    }

    const plan = planImpact({
      cloudId: deps.cloudId,
      signalId,
      changed: record,
      previousHash: record.previousHash ?? null,
      workItems,
      documents,
      existingGaps,
      walk: walk ?? { steps: [], truncated: false },
      now: deps.now,
    });

    const sectionGaps = await refreshPageSections(deps, record, pageBody, workItems);
    for (const gap of plan.gapsToSave) {
      await deps.repos.gaps.save(gap);
    }
    for (const gap of sectionGaps) {
      await deps.repos.gaps.save(gap);
    }
    for (const item of plan.gapsToResolve) {
      await deps.repos.gaps.resolve(item.gapId, deps.now);
    }

    const report: ImpactReport = {
      ...plan.report,
      // L5: the stored report must count the section gaps too, or it claims
      // fewer gaps than the rows it is paired with.
      gapsCreated: plan.report.gapsCreated + sectionGaps.length,
      truncated: plan.report.truncated || edgeScan.truncated,
    };
    // One report per signal, written once even when two invocations race.
    await deps.repos.impacts.saveOnce(report);

    await deps.repos.signals.save({
      ...signal,
      status: "processed",
      processedAt: deps.now,
      attempts: 1,
    });

    const clock: Clock = deps.clock ?? { nowIso: () => deps.now };
    const ids: IdFactory =
      deps.ids ?? {
        next: (prefix: string) => `${prefix}:${sha256Hex(`${signalId}:${prefix}`).slice(0, 24)}`,
      };
    await appendAudit(
      deps.store,
      buildAuditRecord(
        {
          cloudId: deps.cloudId,
          actor: "app",
          action: `trigger.${event.eventType}`,
          targetId: event.sourceRef,
        },
        clock,
        ids,
      ),
    );

    return outcome({
      ...base,
      status: "processed",
      signalId,
      impactId: report.id,
      gapsCreated: plan.gapsToSave.length + sectionGaps.length,
      gapsResolved: plan.gapsToResolve.length,
      attempts: 1,
    });
  } catch (error) {
    // Partial failure: record a coded attempt, write no impact, claim nothing.
    const code = error instanceof Error && error.name === "StoreError" ? "STORAGE_UNAVAILABLE" : "INTERNAL";
    if (reservedSignalId !== null) {
      // Mark the reserved content signal so the DLQ retry resumes it. A row
      // that already reached `processed` stays processed: only the audit write
      // can fail after that point, and the work itself is done.
      await deps.store
        .updateWithRetry<Signal>("ci-signal", reservedSignalId, (current) => {
          if (current === undefined || current.status === "processed") {
            return null;
          }
          return {
            ...current,
            status: "pending",
            attempts: current.attempts + 1,
            lastErrorCode: code,
          };
        })
        .catch(() => undefined);
    }
    const signalId = signalIdFor(`${event.product}:${event.sourceId}:error:${event.eventType}`);
    const attempts = await saveFailureSignal(
      deps,
      signalId,
      { sourceRef: event.sourceRef, sourceId: event.sourceId, signalType: event.signalType },
      code,
    ).catch(() => POLICY_V1.deadLetterMaxAttempts);
    await enqueueDeadLetter(deps, event, code);
    return outcome({ ...base, status: "failed", signalId, reason: code, attempts });
  }
}

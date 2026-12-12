/**
 * L7: one verified read of an issue, rich enough for the panel and for Rovo.
 *
 * This module holds types only. `adapters/forgeContext.ts` produces the value
 * with the same `asUser()` route the issue panel uses; `rovo/*` consumes it
 * without knowing how the reads were made. The Graphify rule stays intact:
 * core never imports an adapter or a Rovo module.
 */

import type { IssueContextResponse } from "./panel";
import type { ContextGap, Relationship, SourceRecord } from "./types";
import type { SectionDiff, SectionDocument } from "./adfDiff";
import type { CodeMatch } from "./codeContext";
import type { HumanProfile } from "./humanContext";

/** One page, its stored tree, its current tree and the proven diff. */
export interface SectionTreePair {
  /** SourceRecord id of the page (`page:12345`). */
  sourceId: string;
  before: SectionDocument;
  after: SectionDocument;
  diff: SectionDiff;
}

export interface HydratedIssueContext {
  /** What the panel renders: visible gaps, assessment and coverage. */
  response: IssueContextResponse;
  /** Every gap the rules produced, including the ones the panel suppressed. */
  gaps: ContextGap[];
  /** Source ids this user proved readable in this request (P11). */
  verifiedSourceIds: ReadonlySet<string>;
  /** Open graph edges built from this verified read. */
  edges: Relationship[];
  /** The issue record, or null when the read was degraded. */
  issue: SourceRecord | null;
  /** Pages read in this request, in reference order. */
  pages: SourceRecord[];
  /** Pages whose stored tree differs from the current one. */
  sectionTrees: SectionTreePair[];
  /**
   * Current documents of every linked readable page, in reference order.
   * Unlike `sectionTrees`, present even when nothing changed in this read:
   * discovery and contradiction checks compare claims across documents,
   * not only across versions.
   */
  linkedDocuments?: Array<{ sourceId: string; document: SectionDocument }>;
  /** L8: the issue description as sections, so its claims have block ids. */
  issueDocument: SectionDocument;
  /** P1: the calling user's profile, or null when none is stored. */
  profile?: HumanProfile | null;
  /** P1: indexed modules that match this issue, never an invented path. */
  codeMatches?: CodeMatch[];
}

/**
 * L7: a block id (`page:9#hash`) is verified when the page it belongs to was
 * read as this user in this request. The block has no record of its own, so
 * the base id is the proof. Nothing else is added.
 */
export function expandVerifiedBlocks(
  gaps: readonly ContextGap[],
  verified: ReadonlySet<string>,
): Set<string> {
  const out = new Set(verified);
  for (const gap of gaps) {
    for (const id of gap.evidenceIds) {
      const at = id.indexOf("#");
      if (at > 0 && out.has(id.slice(0, at))) {
        out.add(id);
      }
    }
  }
  return out;
}

/**
 * L7: the trigger path stores a `requirementChange` gap when a page changes.
 * The panel and Rovo do not recompute that rule (they have no previous tree
 * once the trigger stored the new one), so an open stored gap is carried into
 * this read. Only that rule is carried: every other rule is recomputed here,
 * and a resolved or superseded row is never revived.
 */
export function mergeCarriedGaps(
  recomputed: readonly ContextGap[],
  stored: readonly ContextGap[],
): ContextGap[] {
  const ids = new Set(recomputed.map((gap) => gap.id));
  const carried = stored.filter(
    (gap) =>
      gap.resolvedAt === undefined &&
      gap.supersededById === undefined &&
      gap.ruleId === "requirementChange" &&
      !ids.has(gap.id),
  );
  return [...recomputed, ...carried];
}

/** A degraded read carries no data: no gap, no edge, no record. */
export function emptyHydration(response: IssueContextResponse): HydratedIssueContext {
  return {
    response,
    gaps: [],
    verifiedSourceIds: new Set<string>(),
    edges: [],
    issue: null,
    pages: [],
    sectionTrees: [],
    linkedDocuments: [],
    issueDocument: { sections: [], truncated: false },
  };
}

/**
 * L7: one verified hydration, four tool payloads.
 *
 * Pure mapping. It reads the hydration the adapter produced with `asUser()`
 * and never invents an id: an evidence id that was not verified is not added.
 * When the hydration cannot serve a tool, `null` is returned and the caller
 * refuses instead of running the tool on empty input.
 */

import { workEntityId } from "../core/graph";
import { expandVerifiedBlocks } from "../core/hydration";
import type { HydratedIssueContext } from "../core/hydration";
import type { BriefSectionInput } from "../intelligence/adapter";

/** The section changes that carry block evidence, one entry per section. */
export function briefSectionsFrom(hydrated: HydratedIssueContext): BriefSectionInput[] {
  const bySection = new Map<string, BriefSectionInput>();
  for (const gap of hydrated.gaps) {
    if (
      gap.sectionId === undefined ||
      gap.headingPath === undefined ||
      gap.changeKind === undefined
    ) {
      continue;
    }
    if (gap.changeKind === "cosmetic") {
      continue;
    }
    const key = `${gap.workItemId}|${gap.sectionId}`;
    const entry = bySection.get(key) ?? {
      sectionId: gap.sectionId,
      headingPath: [...gap.headingPath],
      changeKind: gap.changeKind,
      evidence: [] as Array<{ sourceId: string; blockHash: string }>,
    };
    const evidence = entry.evidence as Array<{ sourceId: string; blockHash: string }>;
    for (const id of gap.evidenceIds) {
      const at = id.indexOf("#");
      if (at <= 0) {
        continue;
      }
      evidence.push({ sourceId: id.slice(0, at), blockHash: id.slice(at + 1) });
    }
    bySection.set(key, { ...entry, evidence });
  }
  return [...bySection.values()].sort((a, b) => (a.sectionId < b.sectionId ? -1 : 1));
}

/**
 * Payload for one tool, from the verified hydration.
 * The caller's request may select a page for the section diff; nothing else
 * from the request reaches a tool as evidence.
 */
export function hydratedPayload(
  tool: string,
  hydrated: HydratedIssueContext,
  request: Readonly<Record<string, unknown>>,
): Record<string, unknown> | null {
  switch (tool) {
    case "get-issue-context-brief":
      return {
        gaps: hydrated.gaps,
        verifiedEvidenceIds: [...expandVerifiedBlocks(hydrated.gaps, hydrated.verifiedSourceIds)],
        sections: briefSectionsFrom(hydrated),
        profile: hydrated.profile ?? null,
        codeMatches: hydrated.codeMatches ?? [],
      };
    case "analyze-blast-radius":
    case "get-blast-radius": {
      const key = hydrated.response.issue?.key ?? null;
      if (key === null) {
        return null;
      }
      const jiraId = `jira:${key.toUpperCase()}`;
      const usesJiraId = hydrated.edges.some(
        (edge) => edge.fromId === jiraId || edge.toId === jiraId,
      );
      return { edges: hydrated.edges, startId: usesJiraId ? jiraId : workEntityId(key) };
    }
    case "detect-temporal-drift":
      if (hydrated.issue === null) {
        return null;
      }
      return {
        issue: hydrated.issue,
        documents: hydrated.pages,
        detectedAt: hydrated.response.checkedAt,
      };
    case "explain-section-diff": {
      const wanted = typeof request.sourceId === "string" ? request.sourceId : null;
      const pair =
        wanted === null
          ? hydrated.sectionTrees.length === 1
            ? hydrated.sectionTrees[0]!
            : null
          : hydrated.sectionTrees.find((item) => item.sourceId === wanted) ?? null;
      if (pair === null) {
        return null;
      }
      return {
        sourceId: pair.sourceId,
        before: pair.before,
        after: pair.after,
        format: "sections",
      };
    }
    default:
      return null;
  }
}

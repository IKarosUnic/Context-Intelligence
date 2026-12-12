/**
 * Shared Jira issue-link literal tables (L2 debt closure).
 *
 * One source of truth for `graph.ts` and `rules.ts`. Matching is by EXACT
 * normalised literal only: no substring heuristics, and an unknown literal
 * never promotes to `blocks`/`dependsOn`. Direction comes from which side's
 * literal matched plus the payload direction, never from guessing.
 */

import { sha256Hex } from "./sha256";
import type { IssueLinkRef } from "./ingest";

export const normLinkLabel = (s: string | null | undefined): string =>
  (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export const BLOCKS_LITERALS = new Set(["blocks", "is blocking"]);
export const BLOCKED_BY_LITERALS = new Set(["is blocked by", "blocked by"]);
export const DEPENDS_ON_LITERALS = new Set(["depends on", "depends"]);
export const DEPENDENCY_OF_LITERALS = new Set(["is depended on by", "depended on by"]);
export const RELATES_LITERALS = new Set(["relates to", "relates"]);
export const CLONES_LITERALS = new Set(["clones", "is cloned by", "cloned by", "clone"]);
/**
 * Verified live on one-atlas-xdza.atlassian.net (12 Dec 2026): link type
 * "Action item" has inward "action item from" and outward "has action item".
 * It is a work-item relation, not a dependency, so it maps to `linksTo`.
 */
export const ACTION_ITEM_LITERALS = new Set(["action item from", "has action item"]);

export type LinkEdgeType = "blocks" | "dependsOn" | "linksTo" | "memberOf";

export interface LinkClassification {
  edgeType: LinkEdgeType;
  /** True when the side's exact literal was present but not recognised. */
  unknownLiteral: boolean;
  /** Non-reversible fingerprint of an unknown literal. Never the raw text. */
  unknownFingerprint: string | null;
}

function fingerprint(direction: string, label: string): string {
  return sha256Hex(`${direction}:${label}`).slice(0, 12);
}

/**
 * Classify one issue link from this issue's perspective.
 * - outwardIssue present: this issue reads its OUTWARD label
 *   ("blocks" = this blocks the target; "depends on" = this depends on it).
 * - inwardIssue present: this issue reads its INWARD label
 *   ("is blocked by" = this depends on the target; "is depended on by"
 *   = this blocks the target).
 * Legacy refs without labels fall back to exact well-known type names only.
 * Unknown side literal -> linksTo, with telemetry fingerprint (no raw text).
 */
export function classifyLink(link: IssueLinkRef): LinkClassification {
  // L7/D8: the Jira `parent` field is hierarchy, not a link type. It is the
  // only source of `memberOf`, and it needs no literal table.
  if (link.hierarchy === "parent") {
    return { edgeType: "memberOf", unknownLiteral: false, unknownFingerprint: null };
  }
  const inward = normLinkLabel(link.inwardLabel);
  const outward = normLinkLabel(link.outwardLabel);
  const isOutward = link.direction === "outward";
  const isInward = link.direction === "inward";
  const sideLabel = isOutward ? outward : isInward ? inward : "";

  if (inward || outward) {
    if (BLOCKS_LITERALS.has(outward) && isOutward) return { edgeType: "blocks", unknownLiteral: false, unknownFingerprint: null };
    if (BLOCKED_BY_LITERALS.has(inward) && isInward) return { edgeType: "dependsOn", unknownLiteral: false, unknownFingerprint: null };
    if (DEPENDS_ON_LITERALS.has(outward) && isOutward) return { edgeType: "dependsOn", unknownLiteral: false, unknownFingerprint: null };
    if (DEPENDENCY_OF_LITERALS.has(inward) && isInward) return { edgeType: "blocks", unknownLiteral: false, unknownFingerprint: null };
    if (RELATES_LITERALS.has(inward) || RELATES_LITERALS.has(outward)) return { edgeType: "linksTo", unknownLiteral: false, unknownFingerprint: null };
    if (CLONES_LITERALS.has(inward) || CLONES_LITERALS.has(outward)) return { edgeType: "linksTo", unknownLiteral: false, unknownFingerprint: null };
    if (ACTION_ITEM_LITERALS.has(inward) || ACTION_ITEM_LITERALS.has(outward)) return { edgeType: "linksTo", unknownLiteral: false, unknownFingerprint: null };
    if (sideLabel) {
      return { edgeType: "linksTo", unknownLiteral: true, unknownFingerprint: fingerprint(link.direction, sideLabel) };
    }
    // Side label absent: fall through to the legacy exact-name mapping.
  }
  const name = normLinkLabel(link.type);
  if (name === "blocks") return { edgeType: isOutward ? "blocks" : "dependsOn", unknownLiteral: false, unknownFingerprint: null };
  if (name === "depends on") return { edgeType: isOutward ? "dependsOn" : "blocks", unknownLiteral: false, unknownFingerprint: null };
  return { edgeType: "linksTo", unknownLiteral: false, unknownFingerprint: null };
}

export interface LinkLiteralTelemetry {
  code: "UNKNOWN_LINK_LITERAL";
  /** sha256 fingerprint prefix; carries no literal text and no private data. */
  fingerprint: string;
  direction: "inward" | "outward";
}

/** Structured, private-data-free telemetry for unknown link literals. */
export function unknownLinkLiteralTelemetry(links: IssueLinkRef[]): LinkLiteralTelemetry[] {
  const seen = new Map<string, LinkLiteralTelemetry>();
  for (const link of links) {
    const c = classifyLink(link);
    if (c.unknownLiteral && c.unknownFingerprint !== null) {
      seen.set(c.unknownFingerprint, {
        code: "UNKNOWN_LINK_LITERAL",
        fingerprint: c.unknownFingerprint,
        direction: link.direction,
      });
    }
  }
  return [...seen.values()].sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : 1));
}

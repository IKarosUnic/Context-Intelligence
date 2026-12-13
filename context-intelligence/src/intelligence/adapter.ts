/**
 * L2/L3 agnostic intelligence adapter.
 *
 * Two capabilities, both deterministic and both optional for the engine:
 * - `synthesize`: a brief. Every sentence cites evidence ids from the input;
 *   unknown ids are dropped. No LLM call, no new fact, no score change.
 * - `extract`: structured obligations and contradictions from a verified
 *   section tree. Every output points at a `sourceId` + `blockHash` that the
 *   caller verified. Anything else is dropped and counted, never repaired.
 */
import { profileTier, type HumanProfile, type ProfileView } from "../core/humanContext";
import type { CodeMatch } from "../core/codeContext";
import type { ContextGap } from "../core/types";
import type { BlastRadius } from "../core/propagation";
import { isRecord } from "../shared/typeGuards";

import { coalesceGaps } from "../core/relevance";
import { coordinationRecommendations, type CoordinationSignal } from "../core/humanContext";
import {
  isNegativeObligation,
  type DocumentSection,
  type SectionChangeKind,
  type SectionDocument,
} from "../core/adfDiff";
import { sha256Hex } from "../core/sha256";

/** The minimum a brief needs to name one changed section and its blocks. */
export interface BriefSectionInput {
  sectionId: string;
  headingPath: string[];
  changeKind: SectionChangeKind;
  evidence: ReadonlyArray<{ sourceId: string; blockHash: string }>;
}

export interface BriefContradiction {
  id: string;
  subject: string;
  sourceA: { sourceId: string; blockHash: string };
  sourceB: { sourceId: string; blockHash: string };
}

export interface BriefDiscoveredSource {
  sourceId: string;
  title: string;
  score: number;
  matchedTerms: string[];
  evidenceIds: string[];
  url: string;
}

export interface BriefInput {
  gaps: ContextGap[];
  verifiedEvidenceIds: ReadonlySet<string>;
  blast?: BlastRadius | null;
  profile: HumanProfile | null;
  changes?: CoordinationSignal[];
  reviewedSourceIds?: ReadonlySet<string>;
  /** L3: the exact sections that changed, with their block evidence. */
  sections?: BriefSectionInput[];
  /** P1: indexed modules that match this requirement. */
  codeMatches?: CodeMatch[];
  /** P2: verified contradictions to surface in the brief. */
  contradictions?: readonly BriefContradiction[];
  /** Unlinked `asUser()`-verified pages discovered via BM25. */
  discoveredSources?: readonly BriefDiscoveredSource[];
  /** Cross-document contradictions involving discovered/unlinked pages. */
  crossDocContradictions?: readonly BriefContradiction[];
}
export interface SynthesizedBrief {
  title: string; summary: string; bullets: Array<{ text: string; evidenceIds: string[] }>;
  evidenceIds: string[]; readinessUnchanged: true; profileApplied: boolean;
  /** P1: the practical view for this profile, or null without a profile. */
  profileView?: ProfileView | null;
  /** P2: verified contradictions surfaced in this brief. */
  contradictions?: readonly BriefContradiction[];
  /** Unlinked `asUser()`-verified pages discovered via BM25. */
  discoveredSources?: readonly BriefDiscoveredSource[];
  /** Cross-document contradictions involving discovered/unlinked pages. */
  crossDocContradictions?: readonly BriefContradiction[];
}

export interface Obligation {
  id: string;
  kind: "obligation";
  text: string;
  sourceId: string;
  sectionId: string;
  blockHash: string;
  headingPath: string[];
}

export interface Contradiction {
  id: string;
  kind: "contradiction";
  sourceId: string;
  sectionId: string;
  blockHashes: string[];
  /** The affirmative obligation. */
  requirementId: string;
  /** The obligation that conflicts with it. */
  conflictingId: string;
  reason: string;
}

export interface StructuredExtraction {
  sourceId: string;
  obligations: Obligation[];
  contradictions: Contradiction[];
  /** Outputs dropped because their evidence was not verified. */
  rejected: { obligations: number; contradictions: number };
}

export interface ExtractionInput {
  sourceId: string;
  document: SectionDocument;
  /** `sourceId::blockHash` keys that this request verified. */
  verifiedBlocks: ReadonlySet<string>;
}

export interface IntelligenceAdapter {
  name: string;
  synthesize(input: BriefInput): SynthesizedBrief;
  extract(input: ExtractionInput): StructuredExtraction;
}

function onlyVerified(ids: string[], allowed: ReadonlySet<string>): string[] {
  return [...new Set(ids.filter((id) => allowed.has(id)))];
}

export const DeterministicBriefSynthesizer: IntelligenceAdapter = {
  name: "deterministic-brief-synthesizer-v1",
  extract(input: ExtractionInput): StructuredExtraction {
    return extractRequirements(input);
  },
  synthesize(input: BriefInput): SynthesizedBrief {
    const profile = input.profile && input.profile.enabled ? input.profile : null;
    const role = profile?.activeRole ?? "developer";
    const density = profile?.density ?? "brief-first";
    const fam = profile?.familiarity ?? "working";
    const verifiedGaps = input.gaps.filter((g) => g.evidenceIds.every((id) => input.verifiedEvidenceIds.has(id)) && g.evidenceClass !== "requires_human_validation" && g.ruleId !== "closedDependency");
    const briefs = coalesceGaps(verifiedGaps, { blastScore: input.blast?.totalScore ?? 0 });
    const bullets: SynthesizedBrief["bullets"] = [];
    for (const b of briefs) {
      const ids = onlyVerified(b.items.flatMap((i) => i.evidenceIds), input.verifiedEvidenceIds);
      if (ids.length === 0) continue;
      const first = b.items[0]!;
      const text = density === "technical-full"
        ? `${b.relevance} · ${first.ruleId} · ${b.count} coalesced finding(s) from ${b.rootSourceId} (latest ${b.latestAt}).`
        : `${b.relevance}: ${b.count} finding(s) need review from ${b.rootSourceId}.`;
      bullets.push({ text, evidenceIds: ids });
    }
    if (input.blast) {
      const ids = onlyVerified(input.blast.affected.flatMap((a) => a.path.map((s) => s.evidenceSourceId)), input.verifiedEvidenceIds);
      if (ids.length > 0) bullets.push({ text: `Blast radius: ${input.blast.activeCount} active item(s), score ${input.blast.totalScore}.`, evidenceIds: ids });
    }
    // L3: the exact section that changed, only when its blocks were verified.
    if (input.sections) {
      for (const change of input.sections) {
        if (change.changeKind !== "requirementChanged" && change.changeKind !== "contextAdded" && change.changeKind !== "contextChanged") continue;
        const ids = onlyVerified(
          change.evidence.map((item) => `${item.sourceId}#${item.blockHash}`),
          input.verifiedEvidenceIds,
        );
        if (ids.length === 0) continue;
        const label = change.headingPath.length === 0 ? "document body" : change.headingPath.join(" / ");
        bullets.push({
          text: `${change.changeKind} in ${label} of ${change.evidence[0]?.sourceId ?? "source"}.`,
          evidenceIds: ids,
        });
      }
    }
    if (input.changes) {
      for (const rec of coordinationRecommendations(input.changes, input.reviewedSourceIds ?? new Set())) {
        const ids = onlyVerified(rec.evidenceIds, input.verifiedEvidenceIds);
        if (ids.length) bullets.push({ text: rec.action, evidenceIds: ids });
      }
    }
    const focus = role === "qa" ? "verification" : role === "tech-lead" ? "decisions and dependencies" : role === "pm" ? "scope and delivery" : "implementation";
    const intro = fam === "onboarding" ? "New to this area — start with the first item and follow its evidence links."
      : fam === "deep-specialist" ? "Specialist view — full causal paths below."
      : "Working view — key findings first.";
    const profileView = buildProfileView({
      profile,
      gaps: verifiedGaps,
      ...(input.sections === undefined ? {} : { sections: input.sections }),
      verifiedEvidenceIds: input.verifiedEvidenceIds,
      ...(input.codeMatches === undefined ? {} : { codeMatches: input.codeMatches }),
    });
    const contradictionsOut = (input.contradictions ?? []).filter((c) =>
      input.verifiedEvidenceIds.has(`${c.sourceA.sourceId}#${c.sourceA.blockHash}`) &&
      input.verifiedEvidenceIds.has(`${c.sourceB.sourceId}#${c.sourceB.blockHash}`),
    );
    const discoveredSourcesOut = input.discoveredSources ?? [];
    const crossDocContradictionsOut = input.crossDocContradictions ?? [];
    return {
      title: `Context for ${role} (${focus})`,
      summary: `${intro} Readiness was not changed by this brief.`,
      bullets,
      evidenceIds: [...new Set(bullets.flatMap((b) => b.evidenceIds))],
      readinessUnchanged: true,
      profileApplied: profile !== null,
      
      profileView,
      ...(contradictionsOut.length ? { contradictions: contradictionsOut } : {}),
      ...(discoveredSourcesOut.length ? { discoveredSources: discoveredSourcesOut } : {}),
      ...(crossDocContradictionsOut.length ? { crossDocContradictions: crossDocContradictionsOut } : {}),
    };
  },
};

/**
 * P1: the practical view a profile gets. Every id was verified by the caller;
 * readiness is never computed here. This changes only what the user reads
 * first, not what the engine found.
 */
export interface ProfileViewInput {
  profile: HumanProfile | null;
  gaps: readonly ContextGap[];
  sections?: readonly BriefSectionInput[];
  verifiedEvidenceIds: ReadonlySet<string>;
  codeMatches?: readonly CodeMatch[];
  driftCount?: number;
  changes?: readonly CoordinationSignal[];
  reviewedSourceIds?: ReadonlySet<string>;
}

function sectionIds(change: BriefSectionInput, verified: ReadonlySet<string>): string[] {
  const ids = change.evidence.map((item) => `${item.sourceId}#${item.blockHash}`);
  return [...new Set(ids.filter((id) => verified.has(id)))];
}

function sectionLabel(change: BriefSectionInput): string {
  return change.headingPath.length === 0 ? "document body" : change.headingPath.join(" / ");
}

function confirmedGaps(gaps: readonly ContextGap[], verified: ReadonlySet<string>): ContextGap[] {
  return gaps.filter(
    (gap) =>
      gap.evidenceClass !== "requires_human_validation" &&
      gap.ruleId !== "closedDependency" &&
      gap.evidenceIds.every((id) => verified.has(id)),
  );
}

export function buildProfileView(input: ProfileViewInput): ProfileView | null {
  const tier = profileTier(input.profile);
  if (tier === "plain") {
    return null;
  }
  const gaps = confirmedGaps(input.gaps, input.verifiedEvidenceIds);
  const changes = (input.sections ?? []).filter(
    (change) => change.changeKind !== "cosmetic" && sectionIds(change, input.verifiedEvidenceIds).length > 0,
  );
  const codeMatches = input.codeMatches ?? [];
  const driftCount = input.driftCount ?? 0;

  if (tier === "onboarding") {
    const readFirst = changes.slice(0, 5).map((change) => ({
      label: `${change.changeKind} in ${sectionLabel(change)}`,
      evidenceIds: sectionIds(change, input.verifiedEvidenceIds),
    }));
    for (const gap of gaps.slice(0, 5 - readFirst.length)) {
      readFirst.push({ label: gap.explanation, evidenceIds: [...gap.evidenceIds] });
    }
    const checklist = ["Read each cited block before you edit."];
    if (driftCount > 0) {
      checklist.push(
        `${driftCount} linked page(s) changed after work started. Confirm the current requirement with the page owner.`,
      );
    }
    if (gaps.length > 0) {
      checklist.push("Resolve each open finding, or record why it is not a blocker.");
    }
    if (codeMatches.length > 0) {
      checklist.push("Open the suggested entry points and confirm they own this requirement.");
    }
    checklist.push("Run the project checks and record the result in the ticket.");
    return {
      kind: "startup-guide",
      objective:
        changes.length > 0
          ? `Make the code match the changed requirement in "${sectionLabel(changes[0]!)}".`
          : gaps.length > 0
            ? `Close the open context finding before you touch code: ${gaps[0]!.explanation}`
            : "Check this task against its linked requirements before you change code.",
      readFirst,
      codeEntryPoints: codeMatches.slice(0, 6).map((match) => ({
        path: match.path,
        symbols: [...match.symbols],
        matchedTerms: [...match.matchedTerms],
      })),
      checklist,
    };
  }

  if (tier === "compact") {
    const blocking = gaps.filter((gap) =>
      ["brokenLink", "missingDocument", "closedDependency", "noOwner"].includes(gap.ruleId),
    );
    return {
      kind: "compact",
      normativeDiffs: changes.slice(0, 10).map((change) => ({
        label: `${change.changeKind} in ${sectionLabel(change)}`,
        evidenceIds: sectionIds(change, input.verifiedEvidenceIds),
      })),
      blockingDependencies: blocking.slice(0, 10).map((gap) => ({
        label: gap.explanation,
        evidenceIds: [...gap.evidenceIds],
      })),
      temporalDrift:
        driftCount === 0
          ? []
          : [`${driftCount} linked page(s) changed after work started.`],
    };
  }

  const recommendations = coordinationRecommendations(
    [...(input.changes ?? [])],
    input.reviewedSourceIds ?? new Set<string>(),
  );
  const changedSources = recommendations.map((rec) => ({
    sourceId: rec.sourceId,
    affectedRoles: [...rec.affectedRoles] as HumanProfile["activeRole"][],
    evidenceIds: [...rec.evidenceIds],
  }));
  const affectedRoles = [...new Set(changedSources.flatMap((item) => item.affectedRoles))];
  const withoutOwner = gaps
    .filter((gap) => gap.ruleId === "noOwner")
    .slice(0, 10)
    .map((gap) => ({ label: gap.explanation, evidenceIds: [...gap.evidenceIds] }));
  return {
    kind: "coordination",
    changedSources,
    affectedRoles,
    withoutOwner,
    note:
      changedSources.length === 0
        ? "No unreviewed change crossed a role boundary in this read."
        : `${changedSources.length} changed source(s) need a named owner in Dev, QA or architecture.`,
  };
}

/** First four significant words: the subject two obligations share or not. */
function subjectKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\b(must|shall|should|required|requires|not|cannot|may|the|a|an|debe|debera|deberá|no|el|la|los|las|de|que)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word.length > 2)
    .slice(0, 4)
    .join(" ");
}

function sectionObligations(sourceId: string, section: DocumentSection, allowed: ReadonlySet<string>): { kept: Obligation[]; rejected: number } {
  const kept: Obligation[] = [];
  let rejected = 0;
  for (const block of section.blocks) {
    if (!block.normative) continue;
    if (!allowed.has(`${sourceId}::${block.blockHash}`)) {
      rejected += 1;
      continue;
    }
    kept.push({
      id: `obl:${sha256Hex(`${sourceId}:${block.blockHash}`).slice(0, 12)}`,
      kind: "obligation",
      text: block.text,
      sourceId,
      sectionId: section.sectionId,
      blockHash: block.blockHash,
      headingPath: [...section.headingPath],
    });
  }
  return { kept, rejected };
}

/**
 * Deterministic structured extraction.
 *
 * An obligation is a normative block (modal verb or criteria row) inside a
 * normative section, whose block hash the caller verified.
 * A contradiction is two verified obligations in the same section with the
 * same subject and opposite polarity. Nothing is inferred across sections: a
 * cross-section claim would need a model, and this adapter does not call one.
 */
export function extractRequirements(input: ExtractionInput): StructuredExtraction {
  const obligations: Obligation[] = [];
  const contradictions: Contradiction[] = [];
  let rejectedObligations = 0;
  let rejectedContradictions = 0;

  for (const section of input.document.sections) {
    if (!section.normative) continue;
    const extracted = sectionObligations(input.sourceId, section, input.verifiedBlocks);
    obligations.push(...extracted.kept);
    rejectedObligations += extracted.rejected;

    const bySubject = new Map<string, Obligation[]>();
    for (const obligation of extracted.kept) {
      const key = subjectKey(obligation.text);
      if (key.length === 0) continue;
      const group = bySubject.get(key) ?? [];
      group.push(obligation);
      bySubject.set(key, group);
    }
    const subjects = [...bySubject.keys()].sort();
    for (const subject of subjects) {
      const group = bySubject.get(subject) ?? [];
      const positive = group.find((item) => !isNegativeObligation(item.text));
      const negative = group.find((item) => isNegativeObligation(item.text));
      if (positive === undefined || negative === undefined) continue;
      const verified = [positive, negative].every((item) =>
        input.verifiedBlocks.has(`${item.sourceId}::${item.blockHash}`),
      );
      if (!verified) {
        rejectedContradictions += 1;
        continue;
      }
      contradictions.push({
        id: `ctr:${sha256Hex(`${input.sourceId}:${positive.blockHash}:${negative.blockHash}`).slice(0, 12)}`,
        kind: "contradiction",
        sourceId: input.sourceId,
        sectionId: section.sectionId,
        blockHashes: [positive.blockHash, negative.blockHash],
        requirementId: positive.id,
        conflictingId: negative.id,
        reason: `Opposite polarity on the same subject (${subject}) in ${section.headingPath.join(" / ") || "document body"}. Check which one holds.`,
      });
    }
  }

  return {
    sourceId: input.sourceId,
    obligations,
    contradictions,
    rejected: { obligations: rejectedObligations, contradictions: rejectedContradictions },
  };
}

/** Every output of an extraction is anchored to a verified block. */
export function assertExtractionGrounded(
  extraction: StructuredExtraction,
  allowed: ReadonlySet<string>,
): boolean {
  const obligationsOk = extraction.obligations.every((item) =>
    allowed.has(`${item.sourceId}::${item.blockHash}`),
  );
  const contradictionsOk = extraction.contradictions.every((item) =>
    item.blockHashes.every((hash) => allowed.has(`${item.sourceId}::${hash}`)),
  );
  return obligationsOk && contradictionsOk;
}

export function assertEvidenceGrounded(brief: SynthesizedBrief, allowed: ReadonlySet<string>): boolean {
  return brief.evidenceIds.every((id) => allowed.has(id)) && brief.bullets.every((b) => b.evidenceIds.every((id) => allowed.has(id)));
}

/**
 * L2 agnostic intelligence adapter. Deterministic synthesizer only here.
 * Every sentence cites evidenceIds from the input; unknown ids are dropped.
 * No LLM call, no new fact, no score change.
 */
import type { HumanProfile } from "../core/humanContext";
import type { ContextGap } from "../core/types";
import type { BlastRadius } from "../core/propagation";
import { coalesceGaps } from "../core/relevance";
import { coordinationRecommendations, type CoordinationSignal } from "../core/humanContext";

export interface BriefInput {
  gaps: ContextGap[];
  verifiedEvidenceIds: ReadonlySet<string>;
  blast?: BlastRadius | null;
  profile: HumanProfile | null;
  changes?: CoordinationSignal[];
  reviewedSourceIds?: ReadonlySet<string>;
}
export interface SynthesizedBrief {
  title: string; summary: string; bullets: Array<{ text: string; evidenceIds: string[] }>;
  evidenceIds: string[]; readinessUnchanged: true; profileApplied: boolean;
}
export interface IntelligenceAdapter {
  name: string;
  synthesize(input: BriefInput): SynthesizedBrief;
}
function onlyVerified(ids: string[], allowed: ReadonlySet<string>): string[] {
  return [...new Set(ids.filter((id) => allowed.has(id)))];
}
export const DeterministicBriefSynthesizer: IntelligenceAdapter = {
  name: "deterministic-brief-synthesizer-v1",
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
    return {
      title: `Context for ${role} (${focus})`,
      summary: `${intro} Readiness was not changed by this brief.`,
      bullets,
      evidenceIds: [...new Set(bullets.flatMap((b) => b.evidenceIds))],
      readinessUnchanged: true,
      profileApplied: profile !== null,
    };
  },
};
export function assertEvidenceGrounded(brief: SynthesizedBrief, allowed: ReadonlySet<string>): boolean {
  return brief.evidenceIds.every((id) => allowed.has(id)) && brief.bullets.every((b) => b.evidenceIds.every((id) => allowed.has(id)));
}

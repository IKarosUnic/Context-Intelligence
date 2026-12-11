/** L2 relevance + coalescence. Deterministic; no LLM, no invented evidence. */
import type { ContextGap } from "./types";
export type RelevanceLevel = "CRITICAL" | "IMPORTANT" | "INFORMATIVE" | "ARCHIVED";
export interface BriefItem { gapId: string; ruleId: string; severity: string; at: string; evidenceIds: string[]; }
export interface ContextBrief {
  id: string; rootSourceId: string; items: BriefItem[]; count: number;
  latestAt: string; relevance: RelevanceLevel; collapsed: boolean;
}
export function classifyRelevance(input: { severity: string; blastScore?: number; hasTemporalDrift?: boolean; resolved?: boolean; statusCategory?: string | null }): RelevanceLevel {
  if (input.resolved) return "ARCHIVED";
  if (input.severity === "high" && ((input.blastScore ?? 0) >= 1 || input.hasTemporalDrift)) return "CRITICAL";
  if (input.severity === "high" || (input.blastScore ?? 0) >= 0.5) return "IMPORTANT";
  if (input.severity === "medium") return "IMPORTANT";
  return "INFORMATIVE";
}
const ROOT = (g: ContextGap) => g.evidenceIds[0] ?? g.workItemId;
export function coalesceGaps(gaps: ContextGap[], opts: { blastScore?: number; driftGapIds?: ReadonlySet<string> } = {}): ContextBrief[] {
  const groups = new Map<string, ContextGap[]>();
  for (const g of gaps) { const r = ROOT(g); groups.set(r, [...(groups.get(r) ?? []), g]); }
  const briefs: ContextBrief[] = [];
  for (const [root, items] of [...groups.entries()].sort((a,b)=>(a[0]<b[0]?-1:1))) {
    const sorted = [...items].sort((a,b)=>(a.detectedAt<b.detectedAt?-1:1));
    const maxSev = (sorted.some(g=>g.severity==="high") ? "high" : sorted.some(g=>g.severity==="medium") ? "medium" : "low");
    const drift = sorted.some(g=> opts.driftGapIds?.has(g.id) || g.ruleId==="temporalDrift");
    briefs.push({
      id: `brief:${root}`, rootSourceId: root,
      items: sorted.map(g=>({ gapId: g.id, ruleId: g.ruleId, severity: g.severity, at: g.detectedAt, evidenceIds: [...g.evidenceIds] })),
      count: sorted.length, latestAt: sorted[sorted.length-1]!.detectedAt,
      relevance: classifyRelevance({ severity: maxSev, blastScore: opts.blastScore, hasTemporalDrift: drift, resolved: sorted.every(g=>g.resolvedAt!==undefined) }),
      collapsed: sorted.length > 1,
    });
  }
  const rank: Record<RelevanceLevel, number> = { CRITICAL: 0, IMPORTANT: 1, INFORMATIVE: 2, ARCHIVED: 3 };
  return briefs.sort((a,b)=> rank[a.relevance]-rank[b.relevance] || (a.latestAt<b.latestAt?1:-1));
}
export function groupByRelevance(briefs: ContextBrief[]): Record<RelevanceLevel, ContextBrief[]> {
  const out: Record<RelevanceLevel, ContextBrief[]> = { CRITICAL: [], IMPORTANT: [], INFORMATIVE: [], ARCHIVED: [] };
  for (const b of briefs) out[b.relevance].push(b);
  return out;
}

/**
 * Human context preferences (L2). Presentation only.
 * Invariant: a profile never changes a factual readiness score and never
 * labels a person. It only orders/focuses text already grounded in evidence.
 */
export type ActiveRole = "developer" | "tech-lead" | "pm" | "qa";
export type Familiarity = "onboarding" | "working" | "deep-specialist";
export type CognitiveDensity = "brief-first" | "technical-full";
export interface HumanProfile {
  cloudId: string; accountId: string; enabled: boolean;
  activeRole: ActiveRole; familiarity: Familiarity; density: CognitiveDensity;
  domainFamiliarity?: Familiarity; cognitiveDensity?: CognitiveDensity;
  updatedAt: string;
}
export const DEFAULT_PROFILE: Omit<HumanProfile,"cloudId"|"accountId"|"updatedAt"> = {
  enabled: true, activeRole: "developer", familiarity: "working", density: "brief-first",
  domainFamiliarity: "working", cognitiveDensity: "brief-first",
};
const ROLES: ActiveRole[] = ["developer","tech-lead","pm","qa"];
const FAM: Familiarity[] = ["onboarding","working","deep-specialist"];
const DEN: CognitiveDensity[] = ["brief-first","technical-full"];
function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}
export function normaliseProfile(raw: unknown, cloudId: string, accountId: string, nowIso: string): HumanProfile {
  const r = (raw && typeof raw === "object") ? raw as Record<string, unknown> : {};
  const fam = pick(r["familiarity"] ?? r["domainFamiliarity"], FAM, DEFAULT_PROFILE.familiarity);
  const den = pick(r["density"] ?? r["cognitiveDensity"], DEN, DEFAULT_PROFILE.density);
  return {
    cloudId, accountId,
    enabled: r["enabled"] !== false,
    activeRole: pick(r["activeRole"], ROLES, DEFAULT_PROFILE.activeRole),
    familiarity: fam, domainFamiliarity: fam,
    density: den, cognitiveDensity: den,
    updatedAt: typeof r["updatedAt"] === "string" ? r["updatedAt"] : nowIso,
  };
}
export function profileKey(accountId: string): string { return accountId; }
export function roleFocus(role: ActiveRole): string[] {
  switch (role) {
    case "qa": return ["verification","acceptance criteria","regression risk"];
    case "tech-lead": return ["decision","dependency","blast radius"];
    case "pm": return ["scope","delivery risk","coordination"];
    default: return ["implementation","dependency","specification"];
  }
}
export interface CoordinationSignal { sourceId: string; changedAt: string; evidenceIds: string[]; }
export interface CoordinationRecommendation { sourceId: string; affectedRoles: ActiveRole[]; action: string; evidenceIds: string[]; }
/** Deterministic cross-role radar: no review evidence => recommend sync, never assert blame. */
export function coordinationRecommendations(changes: CoordinationSignal[], reviews: ReadonlySet<string>): CoordinationRecommendation[] {
  const out: CoordinationRecommendation[] = [];
  for (const c of changes) {
    if (reviews.has(c.sourceId)) continue;
    out.push({ sourceId: c.sourceId, affectedRoles: ["qa","tech-lead","developer","pm"], action: "Share the change with QA, Tech Lead, Dev and PM and record cross-review.", evidenceIds: [...c.evidenceIds] });
  }
  out.sort((a,b)=>(a.sourceId<b.sourceId?-1:1));
  return out;
}
/**
 * P1: the practical shape of a profile view. Presentation only: it never
 * changes readiness, and every item it holds was verified by the caller.
 */
export type ProfileView =
  | {
      kind: "startup-guide";
      objective: string;
      readFirst: Array<{ label: string; evidenceIds: string[] }>;
      codeEntryPoints: Array<{ path: string; symbols: string[]; matchedTerms: string[] }>;
      checklist: string[];
    }
  | {
      kind: "compact";
      normativeDiffs: Array<{ label: string; evidenceIds: string[] }>;
      blockingDependencies: Array<{ label: string; evidenceIds: string[] }>;
      temporalDrift: string[];
    }
  | {
      kind: "coordination";
      changedSources: Array<{ sourceId: string; affectedRoles: ActiveRole[]; evidenceIds: string[] }>;
      affectedRoles: ActiveRole[];
      withoutOwner: Array<{ label: string; evidenceIds: string[] }>;
      note: string;
    };

/** Which practical view a profile gets. Factual scoring is unaffected. */
export function profileTier(profile: HumanProfile | null): "onboarding" | "compact" | "coordination" | "plain" {
  if (profile === null || !profile.enabled) return "plain";
  if (profile.familiarity === "onboarding") return "onboarding";
  if (profile.activeRole === "tech-lead" || profile.activeRole === "pm") return "coordination";
  return "compact";
}

/** Profile orders items; it must be applied after factual scoring. */
export function orderForRole<T extends { ruleId?: string; gapType?: string; severity?: string }>(items: T[], profile: HumanProfile | null): T[] {
  if (!profile || !profile.enabled) return [...items];
  const focus = roleFocus(profile.activeRole);
  const rank = (x: T) => {
    const text = `${x.ruleId ?? ""} ${x.gapType ?? ""}`.toLowerCase();
    let s = 0; for (const f of focus) if (text.includes(f.split(" ")[0]!)) s -= 1;
    return s;
  };
  return [...items].sort((a,b)=> rank(a)-rank(b));
}

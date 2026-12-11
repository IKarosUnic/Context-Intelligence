/** L2 deterministic retention. Bounded, idempotent: a re-run deletes nothing new. */
import { POLICY_V1 } from "../core/policy";
import type { Repositories } from "./repositories";
const DAY = 86_400_000;
export interface RetentionResult { signalsDeleted: number; impactsDeleted: number; auditDeleted: number; truncated: boolean; ranAt: string; }
export function cutoffIso(nowIso: string, days: number): string { return new Date(Date.parse(nowIso) - days * DAY).toISOString(); }
export async function runRetention(repos: Repositories, nowIso: string): Promise<RetentionResult> {
  const sigCut = cutoffIso(nowIso, POLICY_V1.retention.signalsDays);
  const impCut = cutoffIso(nowIso, POLICY_V1.retention.impactsDays);
  const audCut = cutoffIso(nowIso, POLICY_V1.retention.auditDays);
  let truncated = false;
  const sig = await repos.retention.listSignals();
  truncated = truncated || sig.truncated;
  let signalsDeleted = 0;
  for (const s of sig.rows) if (s.receivedAt < sigCut && s.status !== "pending") { await repos.retention.removeSignal(s.id); signalsDeleted++; }
  const imp = await repos.retention.listImpacts();
  truncated = truncated || imp.truncated;
  let impactsDeleted = 0;
  for (const r of imp.rows) if (r.computedAt < impCut) { await repos.retention.removeImpact(r.id); impactsDeleted++; }
  const aud = await repos.retention.listAudit();
  truncated = truncated || aud.truncated;
  let auditDeleted = 0;
  for (const a of aud.rows) if (a.at < audCut) { await repos.retention.removeAudit(a.id); auditDeleted++; }
  return { signalsDeleted, impactsDeleted, auditDeleted, truncated, ranAt: nowIso };
}

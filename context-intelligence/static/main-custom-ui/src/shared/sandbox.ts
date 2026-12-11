/** Local demo dataset. Clearly labelled; never used as verified evidence. */
export interface SandboxNode { id: string; label: string; kind: "spec" | "decision" | "issue" | "gap"; hash: string; updatedAt: string; startedAt?: string; }
export interface SandboxEdge { from: string; to: string; type: "documentsWorkItem" | "blocks" | "dependsOn" | "linksTo"; weight: number; }
export const SANDBOX_NODES: SandboxNode[] = [
  { id: "page:sec-spec", label: "Security Spec", kind: "spec", hash: "a1b2c3d4e5f6a7b8", updatedAt: "2026-12-10T08:00:00.000Z" },
  { id: "page:adr-008", label: "ADR-008", kind: "decision", hash: "b2c3d4e5f6a7b8c9", updatedAt: "2026-12-10T07:00:00.000Z" },
  { id: "jira:AUTH-145", label: "AUTH-145", kind: "issue", hash: "c3d4e5f6a7b8c9d0", updatedAt: "2026-12-09T09:00:00.000Z", startedAt: "2026-12-09T09:00:00.000Z" },
  { id: "jira:AUTH-142", label: "AUTH-142", kind: "issue", hash: "d4e5f6a7b8c9d0e1", updatedAt: "2026-12-08T10:00:00.000Z", startedAt: "2026-12-08T10:00:00.000Z" },
  { id: "jira:QA-38", label: "QA-38", kind: "issue", hash: "e5f6a7b8c9d0e1f2", updatedAt: "2026-12-08T11:00:00.000Z" },
];
export const SANDBOX_EDGES: SandboxEdge[] = [
  { from: "page:sec-spec", to: "jira:AUTH-145", type: "documentsWorkItem", weight: 0.85 },
  { from: "page:adr-008", to: "page:sec-spec", type: "linksTo", weight: 0.35 },
  { from: "jira:AUTH-142", to: "jira:AUTH-145", type: "dependsOn", weight: 0.85 },
  { from: "jira:AUTH-145", to: "jira:QA-38", type: "blocks", weight: 1.0 },
];
export interface SandboxResult { affected: string[]; scores: Record<string, number>; drift: boolean; total: number; }
export function runSandboxSimulation(changedAt: string): SandboxResult {
  const scores: Record<string, number> = {};
  const adj = new Map<string, SandboxEdge[]>();
  for (const e of SANDBOX_EDGES) { adj.set(e.from, [...(adj.get(e.from) ?? []), e]); adj.set(e.to, [...(adj.get(e.to) ?? []), { ...e, from: e.to, to: e.from }]); }
  const visited = new Set<string>(["page:sec-spec"]);
  const queue: Array<{ id: string; depth: number; score: number }> = [{ id: "page:sec-spec", depth: 0, score: 1 }];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur.depth >= 5) continue;
    for (const e of adj.get(cur.id) ?? []) {
      if (visited.has(e.to)) continue;
      visited.add(e.to);
      const s = Math.round(cur.score * e.weight * Math.pow(0.8, cur.depth) * 10000) / 10000;
      scores[e.to] = s;
      queue.push({ id: e.to, depth: cur.depth + 1, score: s });
    }
  }
  const drift = SANDBOX_NODES.some((n) => n.startedAt && n.startedAt < changedAt && n.kind === "issue");
  return { affected: Object.keys(scores), scores, drift, total: Math.round(Object.values(scores).reduce((a, b) => a + b, 0) * 10000) / 10000 };
}

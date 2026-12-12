import { useMemo, useState } from "react";
import type { BlastView, BriefView } from "./context";
import { SANDBOX_NODES, SANDBOX_EDGES, runSandboxSimulation } from "./sandbox";

const ROLE_LABEL: Record<string, string> = { developer: "Dev", "tech-lead": "Tech Lead", qa: "QA", pm: "PM" };
const LEVELS = ["CRITICAL", "IMPORTANT", "INFORMATIVE", "ARCHIVED"] as const;

export function HumanBar(props: {
  role: string; setRole: (v: string) => void; fam: string; setFam: (v: string) => void;
  density: string; setDensity: (v: string) => void; enabled: boolean; setEnabled: (v: boolean) => void;
}) {
  const sel = { fontSize: 13, padding: "6px 8px", borderRadius: 6, border: "1px solid #DFE1E6" } as React.CSSProperties;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }} aria-label="Human context">
      <label style={{ fontSize: 12 }}>Perspective
        <select style={sel} value={props.role} onChange={(e) => props.setRole(e.target.value)}>
          {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      <label style={{ fontSize: 12 }}>Familiarity
        <select style={sel} value={props.fam} onChange={(e) => props.setFam(e.target.value)}>
          <option value="onboarding">Onboarding</option><option value="working">Working</option><option value="deep-specialist">Specialist</option>
        </select></label>
      <label style={{ fontSize: 12 }}>Density
        <select style={sel} value={props.density} onChange={(e) => props.setDensity(e.target.value)}>
          <option value="brief-first">Resumen</option><option value="technical-full">Técnico</option>
        </select></label>
      <label style={{ fontSize: 12 }}><input type="checkbox" checked={props.enabled} onChange={(e) => props.setEnabled(e.target.checked)} /> Profile on</label>
    </div>
  );
}

export function CausalTracer(props: { nodes: Array<{ id: string; label: string; hash: string; updatedAt?: string }>; edges: Array<{ from: string; to: string; type: string }>; blast?: BlastView | null; suppressed: number }) {
  const [selected, setSelected] = useState<string | null>(null);
  const node = props.nodes.find((n) => n.id === selected) ?? props.nodes[0] ?? null;
  const W = 640, H = 150;
  return (
    <section aria-label="Causal path" style={{ border: "1px solid #DFE1E6", borderRadius: 8, padding: 12, marginBottom: 12, background: "#fff" }}>
      <strong style={{ fontSize: 14 }}>Causal path (asUser verified)</strong>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Causal path diagram">
        {props.edges.map((e, i) => {
          const a = props.nodes.findIndex((n) => n.id === e.from); const b = props.nodes.findIndex((n) => n.id === e.to);
          if (a < 0 || b < 0) return null;
          const x1 = 70 + a * ((W - 140) / Math.max(1, props.nodes.length - 1)); const x2 = 70 + b * ((W - 140) / Math.max(1, props.nodes.length - 1));
          return <line key={i} x1={x1} y1={60} x2={x2} y2={60} stroke="#0052CC" strokeWidth={2} markerEnd="url(#arr)" />;
        })}
        <defs><marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#0052CC" /></marker></defs>
        {props.nodes.map((n, i) => {
          const x = 70 + i * ((W - 140) / Math.max(1, props.nodes.length - 1));
          const active = selected === n.id;
          return (
            <g key={n.id} onClick={() => setSelected(n.id)} style={{ cursor: "pointer" }}>
              <rect x={x - 52} y={32} width={104} height={56} rx={8} fill={active ? "#DEEBFF" : "#F4F5F7"} stroke={active ? "#0052CC" : "#DFE1E6"} />
              <text x={x} y={56} textAnchor="middle" fontSize={11} fill="#172B4D">{n.label}</text>
              <text x={x} y={72} textAnchor="middle" fontSize={9} fill="#5E6C84">{n.hash.slice(0, 10)}</text>
            </g>
          );
        })}
      </svg>
      {node && <p style={{ fontSize: 12, margin: "4px 0" }}>Selected: <strong>{node.label}</strong> · hash {node.hash} {node.updatedAt ? `· updated ${node.updatedAt}` : ""} · evidence verified asUser</p>}
      <p style={{ fontSize: 12, color: "#5E6C84" }}>Suppressed evidence (not readable by you): {props.suppressed}{props.blast ? ` · Blast: ${props.blast.activeCount} active, score ${props.blast.totalScore}` : ""}</p>
    </section>
  );
}

export function SandboxPanel() {
  const [result, setResult] = useState<ReturnType<typeof runSandboxSimulation> | null>(null);
  const [changedAt] = useState("2026-12-10T08:00:00.000Z");
  const nodes = SANDBOX_NODES.map((n) => ({ id: n.id, label: n.label, hash: n.hash, updatedAt: n.updatedAt }));
  return (
    <section aria-label="Sandbox simulator" style={{ border: "1px dashed #974F0C", borderRadius: 8, padding: 12, marginBottom: 12, background: "#FFFAE6" }}>
      <strong style={{ fontSize: 14 }}>Sandbox (demo data — not verified evidence)</strong>
      <p style={{ fontSize: 12 }}>Dataset: AUTH-142, AUTH-145, QA-38, ADR-008, Security Spec.</p>
      <button type="button" onClick={() => setResult(runSandboxSimulation(changedAt))} style={{ fontSize: 13, padding: "6px 12px", borderRadius: 4, border: "1px solid #DFE1E6", background: "#fff", cursor: "pointer" }}>
        Simular cambio en especificación
      </button>
      <CausalTracer nodes={nodes} edges={SANDBOX_EDGES.map((e) => ({ from: e.from, to: e.to, type: e.type }))} suppressed={0} />
      {result && <p style={{ fontSize: 13 }}>Affected: {result.affected.join(", ") || "none"} · Total blast {result.total}{result.drift ? " · Temporal drift detected" : ""}</p>}
    </section>
  );
}

export function BriefGroups(props: {
  briefs: BriefView[];
  gapsById: Map<string, { explanation: string; section?: { headingPath: string[]; changeKind: string }; blockEvidenceIds?: string[] }>;
}) {
  const [open, setOpen] = useState(false);
  const grouped = useMemo(() => {
    const g: Record<string, BriefView[]> = { CRITICAL: [], IMPORTANT: [], INFORMATIVE: [], ARCHIVED: [] };
    for (const b of props.briefs) { const arr = g[b.relevance] ?? g.INFORMATIVE!; arr.push(b); }
    return g;
  }, [props.briefs]);
  const primary = [...(grouped.CRITICAL ?? []), ...(grouped.IMPORTANT ?? [])];
  const secondary = [...(grouped.INFORMATIVE ?? []), ...(grouped.ARCHIVED ?? [])];
  const render = (b: BriefView) => (
    <section key={b.id} style={{ border: "1px solid #DFE1E6", borderRadius: 8, padding: 12, marginBottom: 12, background: "#fff" }}>
      <strong style={{ fontSize: 13 }}>{b.relevance} · {b.rootSourceId} · {b.count} finding(s)</strong>
      {b.items.map((it) => {
        const gap = props.gapsById.get(it.gapId);
        const section = gap?.section;
        const blockIds = gap?.blockEvidenceIds ?? it.evidenceIds.filter((id) => id.includes("#"));
        return (
          <div key={it.gapId} style={{ margin: "6px 0" }}>
            <p style={{ fontSize: 12, margin: 0 }}>{it.ruleId} ({it.severity}) at {it.at} — evidence: {it.evidenceIds.join(", ")}</p>
            {section && (
              <p style={{ fontSize: 11, color: "#5E6C84", margin: "2px 0" }}>
                Section {section.headingPath.length === 0 ? "document body" : section.headingPath.join(" / ")} · {section.changeKind}
              </p>
            )}
            {blockIds.length > 0 && (
              <p style={{ fontSize: 11, color: "#5E6C84", margin: "2px 0" }}>
                Verified blocks: {blockIds.join(", ")}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
  return (
    <div>
      {primary.map(render)}
      {primary.length === 0 && <p style={{ fontSize: 13 }}>No CRITICAL or IMPORTANT briefs.</p>}
      {secondary.length > 0 && (
        <>
          <button type="button" onClick={() => setOpen(!open)} style={{ fontSize: 13, padding: "6px 10px", borderRadius: 4, border: "1px solid #DFE1E6", background: "#F4F5F7", cursor: "pointer" }}>
            {open ? "Hide INFORMATIVE / ARCHIVED" : `Show INFORMATIVE / ARCHIVED (${secondary.length})`}
          </button>
          {open && secondary.map(render)}
        </>
      )}
    </div>
  );
}
export { LEVELS };

import { useState } from "react";
import { HealthCard } from "../shared/HealthCard";
import { SandboxPanel } from "../shared/CausalPanel";
import { RecoveryLine, RovoConsole } from "../shared/RovoConsole";
import { CodeIndexPanel } from "../shared/CodeIndexPanel";

const RANK = [
  { key: "AUTH-145", score: 1.72, drift: true, coord: "QA + Tech Lead review pending" },
  { key: "AUTH-142", score: 1.18, drift: false, coord: "Dev review pending" },
  { key: "QA-38", score: 0.64, drift: false, coord: "Blocked by AUTH-145" },
];

export default function App() {
  const [role, setRole] = useState("pm");
  return (
    <main style={{ padding: 16, maxWidth: 900, fontFamily: "inherit" }}>
      <HealthCard surface="globalPage" title="Context Intelligence" />
      <RecoveryLine />
      <section aria-label="Project health" style={{ marginTop: 16 }}>
        <h2 style={{ fontSize: 18 }}>Project health � blast ranking (sandbox data)</h2>
        <label style={{ fontSize: 12 }}>Perspective <select value={role} onChange={(e)=>setRole(e.target.value)}><option value="pm">PM</option><option value="developer">Dev</option><option value="tech-lead">Tech Lead</option><option value="qa">QA</option></select></label>
        <ul>{RANK.map(r=>(<li key={r.key} style={{ fontSize: 13, marginTop: 8 }}><strong>{r.key}</strong> � blast {r.score}{r.drift ? " � temporal drift" : ""} � coordination: {r.coord}</li>))}</ul>
      </section>
      <SandboxPanel />
      <CodeIndexPanel />
      <RovoConsole />
    </main>
  );
}

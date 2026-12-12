import { useState } from "react";
import { HealthCard } from "../shared/HealthCard";
import { SandboxPanel } from "../shared/CausalPanel";
import { RecoveryLine, RovoConsole } from "../shared/RovoConsole";
import { CodeIndexPanel } from "../shared/CodeIndexPanel";
import { TeamRadar } from "../shared/TeamRadar";
import { fetchTeamRadar, type TeamRadarSummaryView } from "../shared/context";

const RANK = [
  { key: "AUTH-145", score: 1.72, drift: true, coord: "QA + Tech Lead review pending" },
  { key: "AUTH-142", score: 1.18, drift: false, coord: "Dev review pending" },
  { key: "QA-38", score: 0.64, drift: false, coord: "Blocked by AUTH-145" },
];

export default function App() {
  const [teamRadar, setTeamRadar] = useState<TeamRadarSummaryView | null>(null);
  const [role, setRole] = useState("pm");
  return (
    <main style={{ padding: 16, maxWidth: 900, fontFamily: "inherit" }}>
      <HealthCard surface="globalPage" title="Context Intelligence" />
      <RecoveryLine />
      <TeamRadar
        checkedAt={teamRadar?.checkedAt ?? ""}
        suppressedCount={teamRadar?.suppressedCount ?? 0}
        perspective={teamRadar?.perspective}
        projects={teamRadar?.projects ?? []}
        persons={teamRadar?.persons ?? []}
        coordinationGaps={teamRadar?.coordinationGaps ?? []}
        truncatedEdges={teamRadar?.truncatedEdges ?? false}
      />
      <SandboxPanel />
      <CodeIndexPanel />
      <RovoConsole />
    </main>
  );
}

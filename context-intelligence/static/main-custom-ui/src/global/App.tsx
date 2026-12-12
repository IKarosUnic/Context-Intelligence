import { useCallback, useEffect, useState } from "react";
import { HealthCard } from "../shared/HealthCard";
import { SandboxPanel } from "../shared/CausalPanel";
import { RecoveryLine, RovoConsole } from "../shared/RovoConsole";
import { CodeIndexPanel } from "../shared/CodeIndexPanel";
import { TeamRadar } from "../shared/TeamRadar";
import { fetchTeamRadar, type TeamRadarSummaryView } from "../shared/context";

export default function App() {
  const [teamRadar, setTeamRadar] = useState<TeamRadarSummaryView | null>(null);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [role, setRole] = useState("tech-lead");

  useEffect(() => {
    let cancelled = false;
    fetchTeamRadar(role)
      .then((radar) => {
        if (!cancelled) setTeamRadar(radar);
      })
      .catch(() => {
        if (!cancelled) setRadarError("The coordination radar could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [role]);
  return (
    <main style={{ padding: 16, maxWidth: 900, fontFamily: "inherit" }}>
      <HealthCard surface="globalPage" title="Context Intelligence" />
      <RecoveryLine />
      <TeamRadar
        checkedAt={teamRadar?.checkedAt ?? ""}
        suppressedCount={teamRadar?.suppressedCount ?? 0}
        perspective={teamRadar?.perspective ?? null}
        projects={teamRadar?.projects ?? []}
        persons={teamRadar?.persons ?? []}
        coordinationGaps={teamRadar?.coordinationGaps ?? []}
        truncatedEdges={teamRadar?.truncatedEdges ?? false}
        role={role}
        onRoleChange={(next) => {
          setRadarError(null);
          setRole(next);
        }}
        loading={teamRadar === null && radarError === null}
        error={radarError}
      />
      <SandboxPanel />
      <CodeIndexPanel />
      <RovoConsole />
    </main>
  );
}

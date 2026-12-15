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
  const isEmptySite =
    teamRadar !== null &&
    radarError === null &&
    teamRadar.projects.length === 0 &&
    teamRadar.persons.length === 0;
  return (
    <main style={{ padding: 16, maxWidth: 900, fontFamily: "inherit" }}>
      <HealthCard surface="globalPage" title="Context Intelligence" />
      <RecoveryLine />
      {isEmptySite && (
        <section
          aria-label="Quick Start"
          style={{
            border: "1px solid #B3D4FF",
            borderRadius: 8,
            padding: 16,
            marginBottom: 12,
            background: "#F4F8FF",
          }}
        >
          <strong style={{ fontSize: 15, color: "#0747A6" }}>Quick Start</strong>
          <p style={{ fontSize: 13, color: "#172B4D", margin: "6px 0 8px 0" }}>
            No issues have been indexed on this site yet. To get started:
          </p>
          <ol style={{ fontSize: 12.5, color: "#42526E", margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
            <li>Open any Jira issue and expand the <strong>Context Intelligence</strong> panel.</li>
            <li>Link at least one Confluence specification page to enable drift and contradiction detection.</li>
            <li>Optional: paste your Graphify code index below to get module recommendations and a <strong>PR Brief</strong>.</li>
          </ol>
        </section>
      )}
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

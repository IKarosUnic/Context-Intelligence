import { useCallback, useEffect, useState } from "react";
import { invoke } from "@forge/bridge";
import type { TeamRadarSummaryView } from "./context";

function round(n: number, d = 0): number {
  const m = Math.pow(10, d);
  return Math.round(n * m) / m;
}

function statusLabel(state: string | undefined): string {
  if (state === undefined) return "";
  if (state.length === 0) return "—";
  if (state.toLowerCase().includes("done") || state.toLowerCase().includes("complete")) return "Done";
  if (state.toLowerCase().includes("in progress")) return "In Progress";
  if (state.toLowerCase().includes("open") || state.toLowerCase().includes("to do")) return "To Do";
  return state;
}

function personName(accountId: string): string {
  if (/^[a-f0-9]{32}$/i.test(accountId)) return accountId.slice(0, 8);
  return accountId;
}

interface Props {
  checkedAt: string;
  suppressedCount: number;
  perspective?: string | null;
  projects: TeamRadarSummaryView["projects"];
  persons: TeamRadarSummaryView["persons"];
  coordinationGaps?: TeamRadarSummaryView["coordinationGaps"];
  truncatedEdges?: boolean;
  /** Controlled perspective. When absent the selector keeps local state. */
  role?: string;
  onRoleChange?: (role: string) => void;
  loading?: boolean;
  error?: string | null;
}

const ROLE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "tech-lead", label: "Tech Lead" },
  { value: "pm", label: "PM" },
  { value: "qa", label: "QA" },
  { value: "developer", label: "Developer" },
];

export function TeamRadar({ checkedAt, suppressedCount, perspective, projects, persons, coordinationGaps = [], truncatedEdges, role: controlledRole, onRoleChange, loading = false, error = null }: Props) {
  const [localRole, setLocalRole] = useState("tech-lead");
  const role = controlledRole ?? localRole;
  const changeRole = (next: string) => {
    setLocalRole(next);
    onRoleChange?.(next);
  };

  return (
    <section style={styles.card} aria-label="Release and coordination radar">
      <strong style={styles.title}>Release & Coordination Radar</strong>
      <p style={styles.note}>
        Live team health from verified issues and edges. Select a perspective to
        focus the view.
      </p>
      <label style={styles.roleLabel}>
        Perspective{" "}
        <select
          value={role}
          onChange={(e) => changeRole(e.target.value)}
          style={styles.select}
        >
          {ROLE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>
      {loading && <p style={styles.state}>Loading the coordination radar…</p>}
      {!loading && error && <p style={styles.warn}>{error}</p>}
      {!loading && !error && checkedAt && (
        <p style={styles.note}>
          Checked {checkedAt}
          {perspective ? ` · viewing as ${perspective}` : ""}
        </p>
      )}

      <div style={styles.row}>
        <div style={styles.metrics}>
          <strong style={{ color: "#0052CC" }}>Projects</strong>
          {projects.length === 0 && (
            <p style={styles.state}>No verified project data in this read.</p>
          )}
          {projects.map((project) => (
            <div key={project.projectKey} style={styles.project}>
              <div style={styles.projectHead}>
                <strong style={{ color: "#172B4D" }}>{project.projectKey}</strong>
                <span style={{ fontSize: 11, color: "#5E6C84" }}>
                  {project.readyCount} ready /{" "}
                  {project.atRiskCount} at risk
                  {project.driftedCount > 0 ? ` · ${project.driftedCount} drifted` : ""}
                  {project.contradictionCount > 0 ? ` · ${project.contradictionCount} contradicted` : ""}
                </span>
              </div>
              {project.bottleneck && (
                <div style={styles.bottleneck}>
                  <span style={{ fontSize: 11, color: "#5E6C84" }}>Bottleneck:</span>{" "}
                  <code>{personName(project.bottleneck.accountId)}</code>
                  <span style={{ fontSize: 11, color: "#5E6C84" }}>
                    {" "}
                    {project.bottleneck.downstreamCount} downstream
                  </span>
                </div>
              )}
              {project.coordinationGaps.length > 0 && (
                <ul style={styles.gapList}>
                  {project.coordinationGaps.slice(0, 3).map((gap, i) => (
                    <li key={i} style={styles.gapItem}>
                      {gap.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {truncatedEdges && (
            <p style={styles.warn}>
              Too many edges — trends are approximate, act from the ticket.
            </p>
          )}
          {suppressedCount > 0 && (
            <p style={styles.warn}>
              {suppressedCount} issue(s) were not readable as you and were left out.
            </p>
          )}
        </div>

        <div style={styles.side}>
          <strong style={{ color: "#172B4D" }}>Busy people</strong>
          {persons.length === 0 && (
            <p style={styles.state}>No verified team pressure in this read.</p>
          )}
          {persons
            .filter((p) => p.downstreamCount >= 2 || p.driftedCount >= 1 || p.assignedCount >= 3)
            .slice(0, 8)
            .map((p) => (
              <div key={p.accountId} style={styles.person}>
                <code style={styles.code}>{personName(p.accountId)}</code>
                <div style={styles.personMeta}>
                  assigned {p.assignedCount}
                  {p.downstreamCount > 0 ? ` · ${p.downstreamCount} deps` : ""}
                  {p.driftedCount > 0 ? ` · ${p.driftedCount} drifted` : ""}
                </div>
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: { border: "1px solid #DFE1E6", borderRadius: 8, padding: 16, marginBottom: 16, background: "#FFFFFF" },
  title: { fontSize: 14, color: "#172B4D" },
  note: { fontSize: 12, color: "#5E6C84", margin: "6px 0 10px" },
  roleLabel: { fontSize: 12, color: "#172B4D" },
  select: { fontSize: 13, padding: "6px 8px", borderRadius: 6, border: "1px solid #DFE1E6" },
  row: { display: "flex", gap: 16, marginTop: 12, flexWrap: "wrap" },
  metrics: { flex: "1 1 auto", minWidth: 260 },
  side: { flex: "0 1 280px", minWidth: 220 },
  state: { fontSize: 12, color: "#5E6C84" },
  warn: { fontSize: 12, color: "#974F0C" },
  project: { borderTop: "1px solid #EBECF0", padding: "8px 0" },
  projectHead: { display: "flex", justifyContent: "space-between", fontSize: 13 },
  bottleneck: { fontSize: 12, color: "#172B4D", marginTop: 4 },
  gapList: { margin: "6px 0 0 16px", padding: 0 },
  gapItem: { fontSize: 12, color: "#172B4D" },
  person: { padding: "6px 0", borderTop: "1px solid #EBECF0" },
  personMeta: { fontSize: 12, color: "#5E6C84" },
  code: { fontSize: 12, color: "#172B4D" },
};

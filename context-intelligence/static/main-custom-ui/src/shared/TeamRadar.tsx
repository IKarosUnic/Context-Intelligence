import { useState } from "react";
import {
  applyBatchSync,
  previewBatchSync,
  type BatchSyncPreviewView,
  type BatchSyncResultView,
  type TeamRadarSummaryView,
} from "./context";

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
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchPreview, setBatchPreview] = useState<BatchSyncPreviewView | null>(null);
  const [batchResult, setBatchResult] = useState<BatchSyncResultView | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [manualPageIds, setManualPageIds] = useState<Record<string, string>>({});

  const pageIdsForProject = (project: TeamRadarSummaryView["projects"][number]): string[] => {
    const out = new Set<string>();
    for (const gap of project.coordinationGaps) {
      if (typeof gap.sourceId === "string") {
        const match = /^(page:\d+)/.exec(gap.sourceId);
        if (match && match[1]) out.add(match[1]);
      }
      for (const ev of gap.evidenceIds) {
        const match = /^(page:\d+)/.exec(ev);
        if (match && match[1]) out.add(match[1]);
      }
    }
    return [...out];
  };

  const handlePreviewBatch = async (sourceId: string) => {
    setBatchBusy(true);
    setBatchError(null);
    setBatchResult(null);
    try {
      const preview = await previewBatchSync(sourceId);
      if (!preview.ok) {
        setBatchError(`No se pudo generar la vista previa (${preview.reason ?? "READ_FAILED"}).`);
        setBatchPreview(null);
        return;
      }
      setBatchPreview(preview);
    } catch {
      setBatchError("Error al consultar los tickets afectados.");
      setBatchPreview(null);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmBatch = async () => {
    if (!batchPreview) return;
    const readyKeys = batchPreview.items.filter((i) => i.status === "ready").map((i) => i.issueKey);
    if (readyKeys.length === 0) return;
    setBatchBusy(true);
    setBatchError(null);
    try {
      const res = await applyBatchSync(batchPreview.sourceId, readyKeys);
      setBatchResult(res);
      if (!res.ok) {
        setBatchError(`Error en la sincronización en cascada (${res.reason ?? "WRITE_FAILED"}).`);
      }
      setBatchPreview(null);
    } catch {
      setBatchError("Error al aplicar las actualizaciones en Jira.");
    } finally {
      setBatchBusy(false);
    }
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
              {project.driftedCount > 0 && (() => {
                const pageIds = pageIdsForProject(project);
                if (pageIds.length > 0) {
                  return (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                      {pageIds.map((pid) => (
                        <button
                          key={pid}
                          type="button"
                          disabled={batchBusy}
                          style={styles.button}
                          onClick={() => void handlePreviewBatch(pid)}
                        >
                          Sincronizar tickets afectados ({pid})
                        </button>
                      ))}
                    </div>
                  );
                }
                const val = manualPageIds[project.projectKey] ?? "";
                return (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6, alignItems: "center" }}>
                    <input
                      type="text"
                      placeholder="page:12345"
                      aria-label={`Confluence page id for ${project.projectKey}`}
                      value={val}
                      onChange={(e) =>
                        setManualPageIds((prev) => ({ ...prev, [project.projectKey]: e.target.value }))
                      }
                      style={{ fontSize: 12, padding: "4px 6px", border: "1px solid #DFE1E6", borderRadius: 4, width: 120 }}
                    />
                    <button
                      type="button"
                      disabled={batchBusy || val.trim().length === 0}
                      style={styles.button}
                      onClick={() => void handlePreviewBatch(val.trim())}
                    >
                      Sincronizar tickets afectados
                    </button>
                  </div>
                );
              })()}
            </div>
          ))}
          {batchError && <p style={styles.warn}>{batchError}</p>}
          {batchPreview && (
            <div style={styles.previewBox} aria-label="Batch sync preview">
              <strong style={{ fontSize: 12, color: "#172B4D" }}>
                Vista previa en cascada — {batchPreview.sourceId} (nada enviado aún)
              </strong>
              {batchPreview.suppressedCount > 0 && (
                <p style={styles.note}>
                  {batchPreview.suppressedCount} ticket(s) oculto(s) por permisos asUser().
                </p>
              )}
              {batchPreview.items.length === 0 && (
                <p style={styles.state}>No hay tickets accesibles vinculados a esta página.</p>
              )}
              {batchPreview.items.map((item) => (
                <div key={item.issueKey} style={{ marginTop: 6, fontSize: 12 }}>
                  <strong>{item.issueKey}</strong>:{" "}
                  {item.status === "ready" ? (
                    <span style={{ color: "#006644" }}>Listo para actualizar</span>
                  ) : (
                    <span style={{ color: "#5E6C84" }}>Omitido ({item.reason ?? "SKIPPED"})</span>
                  )}
                  {item.status === "ready" && item.diffSegments && (
                    <div style={{ fontSize: 11, whiteSpace: "pre-wrap", marginTop: 4 }}>
                      {item.diffSegments.map((seg, i) => (
                        <span
                          key={i}
                          style={
                            seg.status === "added"
                              ? { background: "#E3FCEF", color: "#006644" }
                              : seg.status === "removed"
                                ? { background: "#FFEBE6", color: "#BF2600", textDecoration: "line-through" }
                                : undefined
                          }
                        >
                          {seg.value}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  disabled={batchBusy || batchPreview.items.filter((i) => i.status === "ready").length === 0}
                  style={styles.confirmBtn}
                  onClick={() => void handleConfirmBatch()}
                >
                  Confirmar y actualizar {batchPreview.items.filter((i) => i.status === "ready").length} tickets
                </button>
                <button
                  type="button"
                  disabled={batchBusy}
                  style={styles.button}
                  onClick={() => setBatchPreview(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
          {batchResult && (
            <div style={styles.previewBox} aria-label="Batch sync result">
              <strong style={{ fontSize: 12, color: "#172B4D" }}>
                Resultado cascada ({batchResult.sourceId}): {batchResult.updated} actualizado(s), {batchResult.skipped} omitido(s)
                {batchResult.suppressedCount > 0 ? `, ${batchResult.suppressedCount} oculto(s)` : ""}
              </strong>
              <ul style={styles.gapList}>
                {batchResult.results.map((r) => (
                  <li key={r.issueKey} style={styles.gapItem}>
                    {r.issueKey}: {r.ok ? (r.idempotent ? "ya aplicado" : "actualizado") : `error (${r.reason ?? "FAILED"})`}
                  </li>
                ))}
              </ul>
            </div>
          )}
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
  button: {
    fontSize: 12,
    padding: "5px 9px",
    border: "1px solid #DFE1E6",
    borderRadius: 4,
    background: "#F4F5F7",
    color: "#172B4D",
    cursor: "pointer",
  },
  confirmBtn: {
    fontSize: 12,
    padding: "5px 9px",
    border: "1px solid #0052CC",
    borderRadius: 4,
    background: "#0052CC",
    color: "#FFFFFF",
    cursor: "pointer",
  },
  previewBox: {
    marginTop: 10,
    padding: 10,
    border: "1px solid #FFAB00",
    borderRadius: 6,
    background: "#FFFAE6",
  },
};

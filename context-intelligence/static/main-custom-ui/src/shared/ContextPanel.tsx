import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "@forge/bridge";
import { HumanBar, CausalTracer, BriefGroups, humanChangeLabel } from "./CausalPanel";
import { DiscoveryPanel } from "./DiscoveryPanel";
import { ProfileGuide } from "./ProfileGuide";
import {
  buildContextDiagramFromIssue,
  buildGuidedWorkflowSteps,
} from "./exportContextDiagram";
import { generatePrBrief } from "../../../../src/core/prBrief";
import { evaluatePreFlight } from "../../../../src/core/impact";
import {
  applyAcceptanceCriteriaSync,
  applyConfluenceSectionPatch,
  applyRemediation,
  currentIssueKey,
  currentModalView,
  dismissImplementationSyncProposal,
  fetchHumanProfile,
  fetchIssueContext,
  fetchRecoveryStatus,
  previewAcceptanceCriteriaSync,
  previewConfluenceSectionPatch,
  saveHumanProfile,
  type DirectEditResultView,
  type GapView,
  type ImplementationSyncProposalView,
  type IssueContextView,
  type PreFlightStatusView,
  type RecoveryStatusView,
} from "./context";

const SEVERITY_COLOUR: Record<GapView["severity"], string> = {
  high: "#BF2600",
  medium: "#974F0C",
  low: "#5E6C84",
};

const STATE_LABEL: Record<string, string> = {
  ready: "Ready — checked, no gaps found",
  needs_attention: "Needs attention",
  unknown: "Not enough evidence to check",
};

const PREFLIGHT_STYLE: Record<
  PreFlightStatusView,
  { bg: string; border: string; badgeBg: string; badgeFg: string }
> = {
  clear_to_code: {
    bg: "#E3FCEF",
    border: "#36B37E",
    badgeBg: "#006644",
    badgeFg: "#FFFFFF",
  },
  hold_conflicts: {
    bg: "#FFEBE6",
    border: "#FF5630",
    badgeBg: "#BF2600",
    badgeFg: "#FFFFFF",
  },
  hold_unreviewed_drift: {
    bg: "#FFFAE6",
    border: "#FFAB00",
    badgeBg: "#974F0C",
    badgeFg: "#FFFFFF",
  },
};

const REASON_LABEL: Record<string, string> = {
  issue_not_read: "The issue itself could not be read.",
  discovery_remote_links_failed: "Linked pages could not be searched completely.",
  truncated_links: "Some links were not checked.",
  truncated_pages: "Some pages were not checked.",
  page_body_unavailable: "One linked page had no readable body.",
  page_empty: "One linked page is empty.",
  page_forbidden: "One linked page could not be read.",
  page_unavailable: "One linked page could not be read.",
  page_not_checked: "One linked page was not checked.",
  page_not_found: "One linked page no longer exists.",
  hidden_gaps_present: "Some findings could not be verified for your account.",
  insufficient_evidence: "There is not enough evidence for a full check.",
};

/**
 * Task 2 context panel. Read-only. Renders only what the resolver returned.
 * Never implies that anything in Jira was changed.
 */
export function ContextPanel() {
  const [data, setData] = useState<IssueContextView | null>(null);
  const [recovery, setRecovery] = useState<RecoveryStatusView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [role, setRole] = useState("developer");
  const [fam, setFam] = useState("working");
  const [density, setDensity] = useState("brief-first");
  const [profileOn, setProfileOn] = useState(true);
  const [prBriefPreview, setPrBriefPreview] = useState<string | null>(null);
  const [prBriefStatus, setPrBriefStatus] = useState<string | null>(null);
  const [acPending, setAcPending] = useState<{
    criteria: string[];
    evidenceIds: string[];
    operationKey: string;
    result: DirectEditResultView;
  } | null>(null);
  const [acMessage, setAcMessage] = useState<string | null>(null);
  const [acBusy, setAcBusy] = useState(false);
  const [reviewedGapIds, setReviewedGapIds] = useState<Set<string>>(() => new Set());
  const [isCausalModal, setIsCausalModal] = useState(false);
  const [localGraphExpanded, setLocalGraphExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    currentModalView()
      .then((mv) => {
        if (!cancelled && mv === "causal-graph") {
          setIsCausalModal(true);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const openCausalModal = useCallback(() => {
    try {
      const modal = new Modal({
        resource: "main-custom-ui/panel",
        size: "max",
        context: { modalView: "causal-graph", issueKey: data?.issue?.key ?? "" },
      });
      void Promise.resolve(modal.open()).catch(() => {
        setLocalGraphExpanded((prev) => !prev);
      });
    } catch {
      setLocalGraphExpanded((prev) => !prev);
    }
  }, [data]);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncPatchPending, setSyncPatchPending] = useState<{
    proposalId: string;
    pageId: string;
    operationKey: string;
    targetBlockHash: string;
    replacementText: string;
    evidenceIds: string[];
    result: DirectEditResultView;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    currentIssueKey()
      .then(async (key) => {
        if (key === null) {
          throw new Error("No issue context was provided.");
        }
        return fetchIssueContext(key);
      })
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not check this issue.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    let cancelled = false;
    fetchRecoveryStatus()
      .then((status) => {
        if (!cancelled) {
          setRecovery(status);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRecovery(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const checkAgain = useCallback(() => setReloadKey((value) => value + 1), []);

  const diagram = useMemo(
    () => (data ? buildContextDiagramFromIssue(data) : { nodes: [], edges: [] }),
    [data],
  );

  const workflowSteps = useMemo(
    () =>
      data
        ? buildGuidedWorkflowSteps({
            issueKey: data.issue?.key ?? "",
            role,
            familiarity: fam,
            gaps: data.gaps,
            profileView: data.profileView,
            codeMatches: data.codeMatches,
            blastRadius: data.blastRadius,
            temporalDrift: data.temporalDrift,
            suppressedCount: data.suppressedEvidenceCount,
          })
        : [],
    [data, role, fam],
  );

  useEffect(() => {
    let cancelled = false;
    fetchHumanProfile()
      .then((profile) => {
        if (!cancelled && profile !== null) {
          if (typeof profile.activeRole === "string") setRole(profile.activeRole);
          if (typeof profile.familiarity === "string") setFam(profile.familiarity);
          if (typeof profile.density === "string") setDensity(profile.density);
          if (typeof profile.enabled === "boolean") setProfileOn(profile.enabled);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const changeProfile = useCallback(
    (next: { role?: string; fam?: string; density?: string; enabled?: boolean }) => {
      const value = {
        activeRole: next.role ?? role,
        familiarity: next.fam ?? fam,
        density: next.density ?? density,
        enabled: next.enabled ?? profileOn,
      };
      if (next.role !== undefined) setRole(next.role);
      if (next.fam !== undefined) setFam(next.fam);
      if (next.density !== undefined) setDensity(next.density);
      if (next.enabled !== undefined) setProfileOn(next.enabled);
      saveHumanProfile(value)
        .then(() => checkAgain())
        .catch(() => undefined);
    },
    [role, fam, density, profileOn, checkAgain],
  );

  const handleCopyPrBrief = useCallback(() => {
    if (!data || !data.issue) return;
    const requirements = data.gaps.map((g) => ({
      label:
        g.section && g.section.headingPath.length > 0
          ? g.section.headingPath.join(" / ")
          : g.explanation,
      evidenceIds: [
        ...(g.blockEvidenceIds ?? []),
        ...g.evidence.map((e) => e.sourceId),
      ].slice(0, 5),
      ...(g.section?.changeKind ? { changeKind: g.section.changeKind } : {}),
    }));
    const driftIds = Array.isArray(data.temporalDrift)
      ? data.temporalDrift
          .map((d) =>
            d && typeof d === "object" && "documentId" in d
              ? String((d as { documentId: unknown }).documentId)
              : "",
          )
          .filter((s) => s.length > 0)
      : [];
    const contradictions = (data.contradictions ?? []).map((c) => ({
      subject: c.subject,
      sourceA: c.sourceA.blockHash ? `${c.sourceA.sourceId}#${c.sourceA.blockHash}` : c.sourceA.sourceId,
      sourceB: c.sourceB.blockHash ? `${c.sourceB.sourceId}#${c.sourceB.blockHash}` : c.sourceB.sourceId,
      reason: c.reason,
    }));
    const brief = generatePrBrief({
      issueKey: data.issue.key,
      summary: data.issue.summary,
      checkedAt: data.checkedAt,
      role,
      familiarity: fam,
      requirements,
      temporalDrift: driftIds,
      contradictions,
      codeMatches: data.codeMatches ?? [],
      suppressedCount: data.suppressedEvidenceCount,
    });
    setPrBriefPreview(brief);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(brief)
        .then(() => setPrBriefStatus("PR Brief copiado al portapapeles."))
        .catch(() => setPrBriefStatus("PR Brief listo abajo para copiar manualmente."));
    } else {
      setPrBriefStatus("PR Brief listo abajo para copiar manualmente.");
    }
  }, [data, role, fam]);

  const handlePreviewAcSync = useCallback(async () => {
    if (!data?.issue) return;
    const criteria = data.gaps
      .filter((g) => g.section?.changeKind === "requirementChanged" || g.gapType === "outdatedDocument")
      .map((g) => {
        const sec =
          g.section && g.section.headingPath.length > 0
            ? `[${g.section.headingPath.join(" / ")}] `
            : "";
        return `${sec}${g.explanation}`.slice(0, 300);
      })
      .slice(0, 10);
    if (criteria.length === 0) {
      setAcMessage("No hay requisitos verificados pendientes para sincronizar.");
      return;
    }
    const evidenceIds = [
      ...new Set(
        data.gaps.flatMap((g) => [
          ...(g.blockEvidenceIds ?? []),
          ...g.evidence.map((e) => e.sourceId),
        ]),
      ),
    ].slice(0, 10);
    const operationKey = `rm:syncAC:${data.issue.key}:${data.checkedAt.replace(/[^0-9]/g, "").slice(0, 14)}`;
    setAcBusy(true);
    setAcMessage(null);
    try {
      const result = await previewAcceptanceCriteriaSync({
        issueKey: data.issue.key,
        operationKey,
        criteria,
        evidenceIds,
      });
      if (!result.ok) {
        setAcMessage(`Preview rechazado: ${result.reason ?? "READ_FAILED"}.`);
        setAcPending(null);
        return;
      }
      setAcPending({ criteria, evidenceIds, operationKey, result });
    } catch {
      setAcMessage("No se pudo generar la vista previa de Acceptance Criteria.");
    } finally {
      setAcBusy(false);
    }
  }, [data]);

  const handleConfirmAcSync = useCallback(async () => {
    if (!data?.issue || !acPending) return;
    setAcBusy(true);
    try {
      const res = await applyAcceptanceCriteriaSync({
        issueKey: data.issue.key,
        operationKey: acPending.operationKey,
        criteria: acPending.criteria,
        evidenceIds: acPending.evidenceIds,
        approved: true,
      });
      setAcMessage(
        res.ok
          ? res.idempotent
            ? "Esta sincronización ya se había aplicado."
            : "Acceptance Criteria actualizado en Jira."
          : `Error: ${res.reason ?? "WRITE_FAILED"}.`,
      );
      setAcPending(null);
      if (res.ok) checkAgain();
    } catch {
      setAcMessage("No se pudo actualizar la descripción en Jira.");
    } finally {
      setAcBusy(false);
    }
  }, [data, acPending, checkAgain]);

  const preFlight = useMemo(() => {
    if (!data) return null;
    if (data.preFlight) return data.preFlight;
    return evaluatePreFlight({
      assessment: data.assessment
        ? {
            state: data.assessment.state,
            detection: data.assessment.detection,
            coverageReasons: data.assessment.coverageReasons,
          }
        : null,
      gaps: data.gaps.map((g) => ({ gapType: g.gapType, ruleId: g.ruleId })),
      contradictions: (data.contradictions ?? []).map((c) => ({ id: c.id, subject: c.subject })),
      temporalDriftCount: Array.isArray(data.temporalDrift) ? data.temporalDrift.length : 0,
      hiddenGapCount: data.hiddenGapCount,
      suppressedEvidenceCount: data.suppressedEvidenceCount,
    });
  }, [data]);

  const handleApplyProposalNote = useCallback(
    async (proposal: ImplementationSyncProposalView) => {
      if (!data?.issue) return;
      setSyncBusy(true);
      setSyncMessage(null);
      try {
        const res = await applyRemediation({
          kind: "postNote",
          issueKey: data.issue.key,
          operationKey: `rm:syncNote:${proposal.proposalId}`,
          note: proposal.jiraProposal.proposedNote,
          approved: true,
        });
        setSyncMessage(
          res.ok
            ? res.idempotent
              ? "Esta nota de implementación ya estaba publicada en Jira."
              : "Comentario de sincronización publicado en Jira vía asUser()."
            : `Error al publicar en Jira: ${res.reason ?? "WRITE_FAILED"}.`,
        );
      } catch {
        setSyncMessage("No se pudo publicar la nota de implementación en Jira.");
      } finally {
        setSyncBusy(false);
      }
    },
    [data],
  );

  const handlePreviewProposalAc = useCallback(
    async (proposal: ImplementationSyncProposalView) => {
      if (!data?.issue) return;
      const operationKey = `rm:syncAC:${proposal.proposalId}`;
      setAcBusy(true);
      setAcMessage(null);
      try {
        const result = await previewAcceptanceCriteriaSync({
          issueKey: data.issue.key,
          operationKey,
          criteria: proposal.jiraProposal.proposedCriteria,
          evidenceIds: proposal.jiraProposal.evidenceIds,
        });
        if (!result.ok) {
          setAcMessage(`Preview rechazado: ${result.reason ?? "READ_FAILED"}.`);
          return;
        }
        setAcPending({
          criteria: proposal.jiraProposal.proposedCriteria,
          evidenceIds: proposal.jiraProposal.evidenceIds,
          operationKey,
          result,
        });
      } catch {
        setAcMessage("No se pudo previsualizar la actualización de Acceptance Criteria.");
      } finally {
        setAcBusy(false);
      }
    },
    [data],
  );

  const handlePreviewProposalConfluence = useCallback(
    async (proposal: ImplementationSyncProposalView, patchIdx: number) => {
      const target = proposal.confluenceProposals[patchIdx];
      if (!target) return;
      const operationKey = `rm:syncPage:${proposal.proposalId}:${target.pageId}`;
      setSyncBusy(true);
      setSyncMessage(null);
      try {
        const result = await previewConfluenceSectionPatch({
          pageId: target.pageId,
          operationKey,
          targetBlockHash: target.targetBlockHash,
          replacementText: target.proposedReplacementText,
          evidenceIds: target.evidenceIds,
        });
        if (!result.ok) {
          setSyncMessage(`Preview de Confluence rechazado: ${result.reason ?? "READ_FAILED"}.`);
          setSyncPatchPending(null);
          return;
        }
        setSyncPatchPending({
          proposalId: proposal.proposalId,
          pageId: target.pageId,
          operationKey,
          targetBlockHash: target.targetBlockHash,
          replacementText: target.proposedReplacementText,
          evidenceIds: target.evidenceIds,
          result,
        });
      } catch {
        setSyncMessage("No se pudo generar la vista previa de Confluence.");
      } finally {
        setSyncBusy(false);
      }
    },
    [],
  );

  const handleConfirmProposalConfluence = useCallback(async () => {
    if (!syncPatchPending) return;
    setSyncBusy(true);
    try {
      const res = await applyConfluenceSectionPatch({
        pageId: syncPatchPending.pageId,
        operationKey: syncPatchPending.operationKey,
        targetBlockHash: syncPatchPending.targetBlockHash,
        replacementText: syncPatchPending.replacementText,
        evidenceIds: syncPatchPending.evidenceIds,
        approved: true,
      });
      setSyncMessage(
        res.ok
          ? res.idempotent
            ? "Este parche de Confluence ya estaba aplicado."
            : `Confluence page:${syncPatchPending.pageId} actualizado a v${res.versionNumber ?? "?"}.`
          : `Parche rechazado: ${res.reason ?? "WRITE_FAILED"}.`,
      );
      setSyncPatchPending(null);
      if (res.ok) checkAgain();
    } catch {
      setSyncMessage("No se pudo actualizar la página en Confluence.");
    } finally {
      setSyncBusy(false);
    }
  }, [syncPatchPending, checkAgain]);

  const handleDismissProposal = useCallback(
    async (proposalId: string) => {
      if (!data?.issue) return;
      setSyncBusy(true);
      try {
        await dismissImplementationSyncProposal(data.issue.key, proposalId);
        checkAgain();
      } finally {
        setSyncBusy(false);
      }
    },
    [data, checkAgain],
  );

  if (isCausalModal) {
    return (
      <main style={{ ...styles.page, padding: 16 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 10,
          }}
        >
          <div>
            <h1 style={styles.h1}>
              Mapa Causal y Diff{data?.issue?.key ? ` — ${data.issue.key}` : ""}
            </h1>
            <p style={{ ...styles.sub, margin: "2px 0 0 0" }}>
              Solo fuentes accesibles para ti (asUser). Selecciona cualquier nodo para inspeccionar evidencia y diff visual.
            </p>
          </div>
          <span
            aria-label="Aislamiento de permisos"
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              padding: "2px 8px",
              borderRadius: 999,
              background: "#E9F2FF",
              color: "#0747A6",
              border: "1px solid #B3D4FF",
              whiteSpace: "nowrap",
            }}
          >
            Solo fuentes accesibles para ti (asUser)
          </span>
        </div>
        {loading && <p style={styles.state}>Cargando mapa causal…</p>}
        {!loading && error && <p style={styles.bad}>{error}</p>}
        {!loading && data && (
          <CausalTracer
            nodes={diagram.nodes}
            edges={diagram.edges}
            workflowSteps={workflowSteps}
            role={role}
            familiarity={fam}
            issueKey={data.issue?.key ?? ""}
            checkedAt={data.checkedAt}
            lastCheckedAt={data.lastCheckedAt}
            blast={data.blastRadius}
            suppressed={data.suppressedEvidenceCount}
            allowInlineGraph={true}
            defaultViewMode="graph"
            isModalFullscreen={true}
          />
        )}
      </main>
    );
  }

  return (
    <main style={styles.page}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <h1 style={styles.h1}>Context Intelligence</h1>
        <span
          aria-label="Aislamiento de permisos"
          style={{
            fontSize: 10.5,
            fontWeight: 600,
            padding: "2px 8px",
            borderRadius: 999,
            background: "#E9F2FF",
            color: "#0747A6",
            border: "1px solid #B3D4FF",
            whiteSpace: "nowrap",
          }}
        >
          Solo fuentes accesibles para ti (asUser)
        </span>
      </div>
      <p style={styles.sub}>
        Solo lectura por defecto. Jira y Confluence cambian únicamente cuando confirmas una acción.
      </p>

      {loading && <p style={styles.state}>Checking context…</p>}

      {!loading && error && (
        <section style={styles.card} aria-label="Context error">
          <strong style={styles.bad}>Not checked</strong>
          <p style={styles.text}>{error}</p>
          <button type="button" style={styles.button} onClick={checkAgain}>
            Check again
          </button>
        </section>
      )}

      {!loading && data && (
        <>
          {preFlight && (
            <section
              aria-label="Pre-Flight Check"
              style={{
                border: `1.5px solid ${PREFLIGHT_STYLE[preFlight.status].border}`,
                background: PREFLIGHT_STYLE[preFlight.status].bg,
                borderRadius: "8px",
                padding: "12px 14px",
                marginBottom: "12px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: PREFLIGHT_STYLE[preFlight.status].badgeBg,
                    color: PREFLIGHT_STYLE[preFlight.status].badgeFg,
                    letterSpacing: 0.4,
                  }}
                >
                  {preFlight.label}
                </span>
                <strong style={{ fontSize: 13, color: "#172B4D" }}>{preFlight.headline}</strong>
              </div>
              {preFlight.reasons.length > 0 && (
                <ul style={{ margin: "6px 0 0 0", paddingLeft: 18 }}>
                  {preFlight.reasons.map((r, i) => (
                    <li key={i} style={{ fontSize: 12, color: "#172B4D", lineHeight: 1.45 }}>
                      {r}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <HumanBar
            role={role}
            setRole={(value) => changeProfile({ role: value })}
            fam={fam}
            setFam={(value) => changeProfile({ fam: value })}
            density={density}
            setDensity={(value) => changeProfile({ density: value })}
            enabled={profileOn}
            setEnabled={(value) => changeProfile({ enabled: value })}
          />
          <section style={styles.card} aria-label="Readiness">
            <strong style={styles.stateLabel}>
              {data.assessment === null
                ? "Not checked"
                : (STATE_LABEL[data.assessment.state] ?? "Not checked")}
            </strong>
            {data.issue && (
              <p style={styles.text}>
                {data.issue.key}
                {data.issue.summary ? ` — ${data.issue.summary}` : ""}
              </p>
            )}
            {data.degradedReason && (
              <p style={styles.warn}>{data.degradedReason}</p>
            )}
            {data.assessment && data.assessment.coverageReasons.length > 0 && (
              <ul style={styles.reasonList}>
                {data.assessment.coverageReasons.map((reason) => (
                  <li key={reason} style={styles.note}>
                    {REASON_LABEL[reason] ?? "Some evidence was not available."}
                  </li>
                ))}
              </ul>
            )}
            <p style={styles.note}>
              Checked {data.checkedAt}. Issue read: {data.coverage.issueRead > 0 ? "yes" : "no"}.
              {data.coverage.pagesWithContent > 0
                ? ` Pages with content: ${data.coverage.pagesWithContent}.`
                : ""}
              {data.coverage.pagesEmpty > 0
                ? ` Empty pages: ${data.coverage.pagesEmpty}.`
                : ""}
              {data.coverage.pagesBodyUnavailable > 0
                ? ` Pages without a body: ${data.coverage.pagesBodyUnavailable}.`
                : ""}
              {data.coverage.pagesNotFound > 0
                ? ` Missing pages: ${data.coverage.pagesNotFound}.`
                : ""}
              {data.coverage.pagesUnreadable > 0
                ? ` Not readable: ${data.coverage.pagesUnreadable}.`
                : ""}
              {data.coverage.pagesNotChecked > 0
                ? ` Not checked: ${data.coverage.pagesNotChecked}.`
                : ""}
              {data.coverage.truncated ? " Some links were not checked." : ""}
            </p>
            {data.lastCheckedAt && data.lastCheckedAt !== data.checkedAt && (
              <p style={styles.note}>Last checked before this: {data.lastCheckedAt}.</p>
            )}
            <p style={styles.note} aria-label="Storage and recovery status">
              Storage: {recovery === null ? "not checked" : recovery.storageOk ? "consistent" : "unavailable"}
              {recovery !== null && recovery.storageOk
                ? ` · Recovery queue: ${recovery.dlqPending} pending, ${recovery.dlqExhausted} exhausted.`
                : "."}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              <button
                type="button"
                style={{
                  ...styles.button,
                  background: "#0052CC",
                  color: "#FFFFFF",
                  borderColor: "#0052CC",
                  fontWeight: 600,
                }}
                onClick={openCausalModal}
              >
                Abrir Mapa Causal y Diff (Pantalla Completa)
              </button>
              <button
                type="button"
                style={styles.button}
                disabled={acBusy || data.gaps.length === 0}
                onClick={() => void handlePreviewAcSync()}
              >
                Sincronizar Acceptance Criteria
              </button>
              <button
                type="button"
                style={styles.button}
                onClick={() => {
                  const target = document.getElementById("ci-discovery-panel");
                  if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                Parchear Confluence
              </button>
              <button type="button" style={styles.button} onClick={handleCopyPrBrief}>
                Copiar PR Brief
              </button>
              <button type="button" style={styles.button} onClick={checkAgain}>
                Actualizar
              </button>
            </div>
            {prBriefStatus && <p style={styles.note}>{prBriefStatus}</p>}
            {prBriefPreview && (
              <pre
                aria-label="PR Brief preview"
                style={{
                  fontSize: 11,
                  whiteSpace: "pre-wrap",
                  background: "#F4F5F7",
                  border: "1px solid #DFE1E6",
                  borderRadius: 6,
                  padding: 8,
                  marginTop: 8,
                  maxHeight: 200,
                  overflow: "auto",
                }}
              >
                {prBriefPreview}
              </pre>
            )}
            {acPending && (
              <div
                aria-label="Acceptance criteria diff preview"
                style={{
                  marginTop: 10,
                  padding: 10,
                  border: "1px solid #FFAB00",
                  borderRadius: 6,
                  background: "#FFFAE6",
                }}
              >
                <strong style={{ fontSize: 12, color: "#172B4D" }}>
                  Vista previa — Acceptance Criteria (nada enviado aún)
                </strong>
                {acPending.result.diffSegments ? (
                  <div style={{ fontSize: 11, lineHeight: 1.5, marginTop: 6, whiteSpace: "pre-wrap" }}>
                    {acPending.result.diffSegments.map((seg, i) => (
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
                ) : (
                  <pre style={{ fontSize: 11, whiteSpace: "pre-wrap" }}>{acPending.result.preview}</pre>
                )}
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <button
                    type="button"
                    disabled={acBusy}
                    onClick={() => void handleConfirmAcSync()}
                    style={{
                      ...styles.button,
                      background: "#0052CC",
                      color: "#FFFFFF",
                      borderColor: "#0052CC",
                    }}
                  >
                    Confirmar y actualizar Jira
                  </button>
                  <button type="button" style={styles.button} disabled={acBusy} onClick={() => setAcPending(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            )}
            {acMessage && <p style={styles.warn}>{acMessage}</p>}
          </section>

          {data.pendingSyncProposals && data.pendingSyncProposals.length > 0 && (
            <section style={styles.card} aria-label="Pending implementation sync proposals">
              <strong style={styles.stateLabel}>
                Propuestas post-código (pendientes de tu aprobación)
              </strong>
              <p style={styles.note}>
                Enviadas por agentes externos vía MCP. Nada se escribe en Jira ni Confluence hasta
                que lo confirmes.
              </p>
              {data.pendingSyncProposals.map((prop) => (
                <div
                  key={prop.proposalId}
                  style={{
                    marginTop: 10,
                    padding: 10,
                    border: "1px solid #B3D4FF",
                    borderRadius: 6,
                    background: "#F4F8FF",
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "#172B4D" }}>
                    {prop.implementationSummary}
                  </div>
                  <div style={{ fontSize: 11, color: "#42526E", marginTop: 4 }}>
                    Graphify:{" "}
                    {prop.fileValidation.verifiedFiles.length > 0
                      ? prop.fileValidation.verifiedFiles.map((f) => f.path).join(", ")
                      : prop.fileValidation.indexAvailable
                        ? "sin coincidencias en el índice"
                        : "índice no cargado"}
                    {prop.fileValidation.unindexedFiles.length > 0
                      ? ` · Sin indexar: ${prop.fileValidation.unindexedFiles.join(", ")}`
                      : ""}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    <button
                      type="button"
                      style={styles.button}
                      disabled={syncBusy}
                      onClick={() => void handleApplyProposalNote(prop)}
                    >
                      Aprobar y comentar Jira
                    </button>
                    <button
                      type="button"
                      style={styles.button}
                      disabled={syncBusy || acBusy}
                      onClick={() => void handlePreviewProposalAc(prop)}
                    >
                      Preview AC en Jira…
                    </button>
                    {prop.confluenceProposals.map((cp, idx) => (
                      <button
                        key={`${cp.pageId}-${cp.targetBlockHash}`}
                        type="button"
                        style={styles.button}
                        disabled={syncBusy}
                        onClick={() => void handlePreviewProposalConfluence(prop, idx)}
                      >
                        Preview Confluence page:{cp.pageId}…
                      </button>
                    ))}
                    <button
                      type="button"
                      style={styles.button}
                      disabled={syncBusy}
                      onClick={() => void handleDismissProposal(prop.proposalId)}
                    >
                      Descartar
                    </button>
                  </div>
                </div>
              ))}
              {syncPatchPending && (
                <div
                  aria-label="Confluence implementation patch preview"
                  style={{
                    marginTop: 10,
                    padding: 10,
                    border: "1px solid #FFAB00",
                    borderRadius: 6,
                    background: "#FFFAE6",
                  }}
                >
                  <strong style={{ fontSize: 12, color: "#172B4D" }}>
                    Vista previa Confluence page:{syncPatchPending.pageId} (v
                    {syncPatchPending.result.versionNumber ?? "?"})
                  </strong>
                  {syncPatchPending.result.diffSegments && (
                    <div style={{ fontSize: 11, lineHeight: 1.5, marginTop: 6, whiteSpace: "pre-wrap" }}>
                      {syncPatchPending.result.diffSegments.map((seg, i) => (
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
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <button
                      type="button"
                      disabled={syncBusy}
                      onClick={() => void handleConfirmProposalConfluence()}
                      style={{
                        ...styles.button,
                        background: "#0052CC",
                        color: "#FFFFFF",
                        borderColor: "#0052CC",
                      }}
                    >
                      Confirmar y parchear Confluence
                    </button>
                    <button
                      type="button"
                      style={styles.button}
                      disabled={syncBusy}
                      onClick={() => setSyncPatchPending(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
              {syncMessage && <p style={styles.warn}>{syncMessage}</p>}
            </section>
          )}
          {role === "qa" && (
            <section
              aria-label="Traspaso QA"
              style={{
                border: "1.5px solid #4C9AFF",
                borderRadius: 8,
                padding: "12px 14px",
                marginBottom: 12,
                background: "#F4F8FF",
                boxSizing: "border-box",
                width: "100%",
              }}
            >
              <strong style={{ fontSize: 13.5, color: "#0747A6" }}>
                Traspaso QA — Criterios a verificar antes de cerrar
              </strong>
              {data.gaps.filter((g) => g.section?.changeKind === "requirementChanged" || g.gapType === "outdatedDocument").length === 0 ? (
                <p style={{ fontSize: 12, color: "#42526E", margin: "6px 0 0 0" }}>
                  No hay requisitos modificados pendientes en esta revisión. Confirma la evidencia enlazada antes de cerrar el ticket.
                </p>
              ) : (
                <ul style={{ margin: "6px 0 0 0", paddingLeft: 18 }}>
                  {data.gaps
                    .filter((g) => g.section?.changeKind === "requirementChanged" || g.gapType === "outdatedDocument")
                    .map((g) => (
                      <li key={`qa-${g.id}`} style={{ fontSize: 12, color: "#172B4D", lineHeight: 1.45, marginBottom: 4 }}>
                        <strong>{humanChangeLabel(g.section?.changeKind ?? g.gapType)}</strong>
                        {g.section?.headingPath && g.section.headingPath.length > 0
                          ? ` (${g.section.headingPath.join(" / ")})`
                          : ""}
                        : {g.explanation}
                      </li>
                    ))}
                </ul>
              )}
            </section>
          )}
          <CausalTracer
            nodes={diagram.nodes}
            edges={diagram.edges}
            workflowSteps={workflowSteps}
            role={role}
            familiarity={fam}
            issueKey={data.issue?.key ?? ""}
            checkedAt={data.checkedAt}
            lastCheckedAt={data.lastCheckedAt}
            blast={data.blastRadius}
            suppressed={data.suppressedEvidenceCount}
            allowInlineGraph={localGraphExpanded}
            defaultViewMode={localGraphExpanded ? "graph" : "workflow"}
            onOpenFullscreenGraph={openCausalModal}
          />
          {data.descriptionState && data.descriptionState !== "present" && (<p style={styles.warn}>Description {data.descriptionState}: not enough evidence � result is unknown, no defect is invented.</p>)}
          {Array.isArray(data.temporalDrift) && data.temporalDrift.length>0 && (<p style={styles.warn}>Temporal drift: {data.temporalDrift.length} linked page(s) changed after work started. See evidence below.</p>)}
          <BriefGroups briefs={data.briefs ?? []} gapsById={new Map(data.gaps.map(g=>[g.id,g]))} />
          <ProfileGuide data={data} onDone={checkAgain} />
          {reviewedGapIds.size > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                padding: "6px 10px",
                marginBottom: 10,
                borderRadius: 6,
                background: "#F4F5F7",
                border: "1px solid #DFE1E6",
                fontSize: 12,
                color: "#42526E",
              }}
            >
              <span>{reviewedGapIds.size} hallazgo(s) marcado(s) como revisado(s)</span>
              <button
                type="button"
                style={{ ...styles.button, fontSize: 11, padding: "4px 8px" }}
                onClick={() => setReviewedGapIds(new Set())}
              >
                Restaurar
              </button>
            </div>
          )}
          {data.gaps
            .filter((gap) => !reviewedGapIds.has(gap.id))
            .map((gap) => (
            <section
              key={gap.id}
              style={{ ...styles.card, width: "100%", boxSizing: "border-box" }}
              aria-label={`Gap ${gap.ruleId}`}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <strong style={{ color: SEVERITY_COLOUR[gap.severity], fontSize: 13.5 }}>
                  {humanChangeLabel(gap.section?.changeKind ?? gap.gapType)}
                </strong>
                <button
                  type="button"
                  style={{ ...styles.button, fontSize: 11, padding: "3px 8px", color: "#42526E" }}
                  onClick={() =>
                    setReviewedGapIds((prev) => {
                      const next = new Set(prev);
                      next.add(gap.id);
                      return next;
                    })
                  }
                >
                  Marcar como revisado
                </button>
              </div>
              <p style={styles.text}>{gap.explanation}</p>
              {gap.section && (
                <p style={styles.note} aria-label="Section change">
                  Sección: {gap.section.headingPath.length === 0 ? "Cuerpo del documento" : gap.section.headingPath.join(" / ")}
                </p>
              )}
              <ul style={styles.evidenceList}>
                {gap.evidence.map((item) => (
                  <li key={item.sourceId} style={styles.evidenceItem}>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      style={styles.link}
                    >
                      {item.title ?? item.sourceId}
                    </a>
                    <div style={styles.meta}>
                      {item.kind} · actualizado {item.sourceUpdatedAt}
                      {item.snapshotVersion ? ` · v${item.snapshotVersion}` : ""}
                    </div>
                    {item.excerpt && <div style={styles.excerpt}>{item.excerpt}</div>}
                  </li>
                ))}
              </ul>
              {(gap.blockEvidenceIds ?? []).length > 0 && (
                <details style={{ marginTop: 6, fontSize: 11, color: "#5E6C84" }}>
                  <summary style={{ cursor: "pointer" }}>
                    Ver evidencia técnica ({(gap.blockEvidenceIds ?? []).length})
                  </summary>
                  <ul style={styles.evidenceList} aria-label="Verified block evidence">
                    {(gap.blockEvidenceIds ?? []).map((id) => (
                      <li key={id} style={styles.evidenceItem}>
                        <code style={styles.blockId}>{id}</code>
                        <div style={styles.meta}>Hash verificado vía asUser()</div>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <p style={styles.note}>
                Severidad {gap.severity.toUpperCase()} · detectado {gap.detectedAt}
              </p>
            </section>
          ))}

          <div id="ci-discovery-panel">
            <DiscoveryPanel issueKey={data.issue?.key ?? ""} />
          </div>

          {data.hiddenGapCount > 0 && (
            <p style={styles.note}>
              {data.hiddenGapCount} finding(s) are not visible to you.
            </p>
          )}

          {data.suppressedEvidenceCount > 0 && (
            <p style={styles.note}>
              {data.suppressedEvidenceCount} evidence item(s) were removed because you
              cannot read them.
            </p>
          )}
        </>
      )}
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    fontFamily:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    color: "#172B4D",
    padding: "12px",
    width: "100%",
    maxWidth: "100%",
    boxSizing: "border-box",
    overflowX: "hidden",
  },
  h1: { fontSize: "20px", margin: "0 0 4px 0" },
  sub: { fontSize: "13px", color: "#5E6C84", margin: "0 0 16px 0" },
  state: { fontSize: "14px" },
  card: {
    border: "1px solid #DFE1E6",
    borderRadius: "8px",
    padding: "16px",
    background: "#FFFFFF",
    marginBottom: "12px",
  },
  bad: { color: "#BF2600", fontSize: "15px" },
  stateLabel: { color: "#172B4D", fontSize: "15px" },
  warn: { color: "#974F0C", fontSize: "13px", margin: "8px 0" },
  text: { fontSize: "14px", lineHeight: 1.5, margin: "8px 0" },
  note: { fontSize: "12px", color: "#5E6C84", lineHeight: 1.5, margin: "8px 0 0 0" },
  button: {
    fontSize: "13px",
    padding: "6px 10px",
    border: "1px solid #DFE1E6",
    borderRadius: "4px",
    background: "#F4F5F7",
    cursor: "pointer",
  },
  evidenceList: { margin: "8px 0 0 0", paddingLeft: "18px" },
  reasonList: { margin: "8px 0 0 0", paddingLeft: "18px" },  evidenceItem: { marginBottom: "10px" },
  link: { fontSize: "13px", color: "#0052CC" },
  meta: { fontSize: "11px", color: "#5E6C84" },
  excerpt: {
    fontSize: "12px",
    color: "#172B4D",
    background: "#F4F5F7",
    padding: "6px 8px",
    borderRadius: "4px",
    marginTop: "4px",
  },
  blockId: {
    fontSize: "11px",
    color: "#172B4D",
    background: "#F4F5F7",
    padding: "2px 4px",
    borderRadius: "3px",
  },
};

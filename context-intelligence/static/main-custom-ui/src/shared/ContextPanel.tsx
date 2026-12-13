import { useCallback, useEffect, useMemo, useState } from "react";
import { HumanBar, CausalTracer, BriefGroups } from "./CausalPanel";
import { DiscoveryPanel } from "./DiscoveryPanel";
import { ProfileGuide } from "./ProfileGuide";
import {
  buildContextDiagramFromIssue,
  buildGuidedWorkflowSteps,
} from "./exportContextDiagram";
import {
  currentIssueKey,
  fetchHumanProfile,
  fetchIssueContext,
  fetchRecoveryStatus,
  saveHumanProfile,
  type GapView,
  type IssueContextView,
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

  return (
    <main style={styles.page}>
      <h1 style={styles.h1}>Context Intelligence</h1>
      <p style={styles.sub}>
        Read-only by default. Jira changes only when you confirm a remediation.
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
            <button type="button" style={styles.button} onClick={checkAgain}>
              Check again
            </button>
          </section>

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
          />
          {data.descriptionState && data.descriptionState !== "present" && (<p style={styles.warn}>Description {data.descriptionState}: not enough evidence � result is unknown, no defect is invented.</p>)}
          {Array.isArray(data.temporalDrift) && data.temporalDrift.length>0 && (<p style={styles.warn}>Temporal drift: {data.temporalDrift.length} linked page(s) changed after work started. See evidence below.</p>)}
          <BriefGroups briefs={data.briefs ?? []} gapsById={new Map(data.gaps.map(g=>[g.id,g]))} />
          <ProfileGuide data={data} onDone={checkAgain} />
          {data.gaps.map((gap) => (
            <section key={gap.id} style={styles.card} aria-label={`Gap ${gap.ruleId}`}>
              <strong style={{ color: SEVERITY_COLOUR[gap.severity], fontSize: 14 }}>
                {gap.severity.toUpperCase()} · {gap.gapType}
              </strong>
              <p style={styles.text}>{gap.explanation}</p>
              {gap.section && (
                <p style={styles.note} aria-label="Section change">
                  Section: {gap.section.headingPath.length === 0 ? "document body" : gap.section.headingPath.join(" / ")}
                  {" · "}{gap.section.changeKind}{" · "}{gap.section.sectionId}
                </p>
              )}
              {(gap.blockEvidenceIds ?? []).length > 0 && (
                <ul style={styles.evidenceList} aria-label="Verified block evidence">
                  {(gap.blockEvidenceIds ?? []).map((id) => (
                    <li key={id} style={styles.evidenceItem}>
                      <code style={styles.blockId}>{id}</code>
                      <div style={styles.meta}>Block hash verified asUser</div>
                    </li>
                  ))}
                </ul>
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
                      {item.kind} · updated {item.sourceUpdatedAt}
                      {item.snapshotVersion ? ` · v${item.snapshotVersion}` : ""}
                    </div>
                    {item.excerpt && <div style={styles.excerpt}>{item.excerpt}</div>}
                  </li>
                ))}
              </ul>
              <p style={styles.note}>
                Rule {gap.ruleId} ({gap.ruleVersion}), detected {gap.detectedAt}.
              </p>
            </section>
          ))}

          <DiscoveryPanel issueKey={data.issue?.key ?? ""} />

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
    padding: "16px",
    maxWidth: "640px",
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

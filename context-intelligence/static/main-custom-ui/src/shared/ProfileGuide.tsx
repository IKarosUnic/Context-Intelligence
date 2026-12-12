import { useCallback, useMemo, useState } from "react";
import {
  applyRemediation,
  previewRemediation,
  type GapView,
  type IssueContextView,
} from "./context";

const ROLE_LABEL: Record<string, string> = {
  developer: "Dev / Junior",
  qa: "QA",
  "tech-lead": "Tech Lead / PM",
};

function evidenceOf(gap: GapView): string[] {
  return [...(gap.blockEvidenceIds ?? []), ...gap.evidence.map((item) => item.sourceId)];
}

function sectionsOf(gaps: GapView[]): Array<{ headingPath: string[]; changeKind: string; evidenceIds: string[] }> {
  return gaps
    .filter((gap) => gap.section !== undefined)
    .map((gap) => ({
      headingPath: gap.section!.headingPath,
      changeKind: gap.section!.changeKind,
      evidenceIds: gap.blockEvidenceIds ?? [],
    }));
}

function labelOf(path: string[]): string {
  return path.length === 0 ? "document body" : path.join(" / ");
}

/** P1: the preview is exactly what the confirm step sends. No hidden field. */
function guidedDraft(issueKey: string, role: string, gaps: GapView[]) {
  const sections = sectionsOf(gaps);
  const evidence = [...new Set(gaps.flatMap(evidenceOf))].slice(0, 10);
  const lines: string[] = [];
  if (role === "qa") {
    lines.push(`Verify the current requirement for ${issueKey}.`);
    for (const section of sections) {
      lines.push(`Test: ${labelOf(section.headingPath)} (${section.changeKind}).`);
      lines.push(`Evidence: ${section.evidenceIds.slice(0, 3).join(", ") || "none recorded"}.`);
      lines.push("Check the old behaviour still passes, then check the new wording.");
    }
    if (sections.length === 0) {
      lines.push("No section change is visible. Confirm the linked page before you test.");
    }
  } else if (role === "tech-lead") {
    lines.push(`Coordinate the change in ${issueKey}.`);
    for (const section of sections) {
      lines.push(`Assign an owner for ${labelOf(section.headingPath)} (${section.changeKind}).`);
    }
    lines.push("Confirm Dev and QA reviewed the cited blocks before work continues.");
  } else {
    lines.push(`Implement the current requirement for ${issueKey}.`);
    if (sections.length > 0) {
      lines.push("Read first:");
      for (const section of sections.slice(0, 5)) {
        lines.push(
          `- ${labelOf(section.headingPath)} (${section.changeKind}): ${section.evidenceIds.slice(0, 2).join(", ") || "no block id"}`,
        );
      }
    }
    lines.push("Steps:");
    lines.push("1. Confirm the cited requirement is still current.");
    lines.push("2. Change the smallest code path that satisfies it.");
    lines.push("3. Run the project checks and record the result here.");
  }
  lines.push(`Evidence: ${evidence.join(", ") || "none recorded"}.`);
  const summary =
    role === "qa"
      ? `Verify requirement change: ${issueKey}`
      : role === "tech-lead"
        ? `Coordinate requirement change: ${issueKey}`
        : `Implement requirement change: ${issueKey}`;
  return { summary: summary.slice(0, 200), description: lines.join("\n").slice(0, 4000) };
}

function briefNote(issueKey: string, checkedAt: string, gaps: GapView[]): string {
  const lines = [`Context brief for ${issueKey} (checked ${checkedAt}).`];
  if (gaps.length === 0) {
    lines.push("No confirmed finding was visible to this user.");
  }
  for (const gap of gaps.slice(0, 10)) {
    const where = gap.section === undefined ? "" : ` [${labelOf(gap.section.headingPath)}]`;
    lines.push(`- ${gap.ruleId}${where}: ${gap.explanation}`);
    lines.push(`  Evidence: ${evidenceOf(gap).slice(0, 5).join(", ") || "none recorded"}.`);
  }
  lines.push("Readiness was not changed by this note.");
  return lines.join("\n").slice(0, 5000);
}

interface Pending {
  input: Record<string, unknown>;
  preview: string;
}

export function ProfileGuide({
  data,
  onDone,
}: {
  data: IssueContextView;
  onDone: () => void;
}) {
  const view = data.profileView ?? null;
  const suggestedRole =
    view?.kind === "coordination" ? "tech-lead" : data.profile?.activeRole === "qa" ? "qa" : "developer";
  const [role, setRole] = useState(suggestedRole);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const issueKey = data.issue?.key ?? "";
  const gaps = useMemo(() => data.gaps, [data.gaps]);

  const askPreview = useCallback(async (input: Record<string, unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await previewRemediation(input);
      if (!result.ok || result.preview === undefined) {
        setMessage(`Preview refused: ${result.reason ?? "INVALID_INPUT"}.`);
        return;
      }
      setPending({ input, preview: result.preview });
    } catch {
      setMessage("The preview failed.");
    } finally {
      setBusy(false);
    }
  }, []);

  const confirm = useCallback(async () => {
    if (pending === null) {
      return;
    }
    setBusy(true);
    try {
      const result = await applyRemediation({ ...pending.input, approved: true });
      setMessage(
        result.ok
          ? result.idempotent === true
            ? "This action was already done. Nothing changed."
            : "Done. Jira returned the new record."
          : `Refused: ${result.reason ?? "WRITE_FAILED"}. Nothing changed.`,
      );
      setPending(null);
      if (result.ok) {
        onDone();
      }
    } catch {
      setMessage("The write failed. Nothing changed.");
    } finally {
      setBusy(false);
    }
  }, [pending, onDone]);

  if (issueKey.length === 0) {
    return null;
  }

  const createGuided = () => {
    const draft = guidedDraft(issueKey, role, gaps);
    void askPreview({
      kind: "createSubtask",
      issueKey,
      operationKey: `rm:createSubtask:${issueKey}:guided-${role}`,
      summary: draft.summary,
      description: draft.description,
    });
  };

  const publishBrief = () => {
    const note = briefNote(issueKey, data.checkedAt, gaps);
    void askPreview({
      kind: "postNote",
      issueKey,
      operationKey: `rm:postNote:${issueKey}:brief-${data.checkedAt}`,
      note,
    });
  };

  return (
    <section style={styles.card} aria-label="Profile view">
      <strong style={styles.title}>
        {view === null
          ? "Context"
          : view.kind === "startup-guide"
            ? "Startup guide (junior)"
            : view.kind === "compact"
              ? "Compact view (senior)"
              : "Coordination view (tech lead / PM)"}
      </strong>

      {view?.kind === "startup-guide" && (
        <div>
          <p style={styles.text}><strong>Goal:</strong> {view.objective}</p>
          {view.readFirst.length > 0 && (
            <>
              <div style={styles.sub}>Read before you code</div>
              <ul style={styles.list}>
                {view.readFirst.map((item, index) => (
                  <li key={index} style={styles.item}>
                    {item.label}
                    {item.evidenceIds.length > 0 && <div><code style={styles.code}>{item.evidenceIds.join(", ")}</code></div>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {view.codeEntryPoints.length > 0 && (
            <>
              <div style={styles.sub}>Suggested code entry points</div>
              <ul style={styles.list}>
                {view.codeEntryPoints.map((entry) => (
                  <li key={entry.path} style={styles.item}>
                    <code style={styles.code}>{entry.path}</code>
                    {entry.symbols.length > 0 ? ` · ${entry.symbols.join(", ")}` : ""}
                    <div style={styles.meta}>matched: {entry.matchedTerms.join(", ")}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div style={styles.sub}>Checklist</div>
          <ul style={styles.list}>
            {view.checklist.map((item, index) => <li key={index} style={styles.item}>{item}</li>)}
          </ul>
        </div>
      )}

      {view?.kind === "compact" && (
        <div>
          <div style={styles.sub}>Normative diffs</div>
          {view.normativeDiffs.length === 0 && <p style={styles.meta}>No section change is visible to you.</p>}
          <ul style={styles.list}>
            {view.normativeDiffs.map((item, index) => (
              <li key={index} style={styles.item}>
                {item.label} <code style={styles.code}>{item.evidenceIds.join(", ")}</code>
              </li>
            ))}
          </ul>
          <div style={styles.sub}>Blocking dependencies</div>
          {view.blockingDependencies.length === 0
            ? <p style={styles.meta}>None found in this read.</p>
            : (
              <ul style={styles.list}>
                {view.blockingDependencies.map((item, index) => (
                  <li key={index} style={styles.item}>{item.label} <code style={styles.code}>{item.evidenceIds.join(", ")}</code></li>
                ))}
              </ul>
            )}
          {view.temporalDrift.length > 0 && <p style={styles.warn}>{view.temporalDrift.join(" ")}</p>}
        </div>
      )}

      {view?.kind === "coordination" && (
        <div>
          <p style={styles.text}>{view.note}</p>
          <div style={styles.sub}>Roles touched by the change</div>
          <p style={styles.meta}>{view.affectedRoles.length === 0 ? "None recorded." : view.affectedRoles.join(", ")}</p>
          {view.changedSources.length > 0 && (
            <ul style={styles.list}>
              {view.changedSources.map((item) => (
                <li key={item.sourceId} style={styles.item}>
                  {item.sourceId} → {item.affectedRoles.join(", ")}
                  <div><code style={styles.code}>{item.evidenceIds.join(", ")}</code></div>
                </li>
              ))}
            </ul>
          )}
          <div style={styles.sub}>Without an owner</div>
          {view.withoutOwner.length === 0
            ? <p style={styles.meta}>No unowned finding in this read.</p>
            : (
              <ul style={styles.list}>
                {view.withoutOwner.map((item, index) => <li key={index} style={styles.item}>{item.label}</li>)}
              </ul>
            )}
        </div>
      )}

      {view === null && (
        <p style={styles.meta}>Choose a perspective above to get a startup, compact or coordination view.</p>
      )}

      {data.codeMatches !== undefined && data.codeMatches.length > 0 && (
        <>
          <div style={styles.sub}>Related code (from the stored index)</div>
          <ul style={styles.list}>
            {data.codeMatches.map((match) => (
              <li key={match.path} style={styles.item}>
                <code style={styles.code}>{match.path}</code>
                <div style={styles.meta}>
                  {match.matchedTerms.join(", ")}
                  {match.symbols.length > 0 ? ` · ${match.symbols.join(", ")}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <div style={styles.sub}>Run an action in Jira</div>
      <div style={styles.row}>
        <label style={styles.meta}>Draft for
          <select value={role} onChange={(event) => setRole(event.target.value)} style={styles.select}>
            {Object.entries(ROLE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <button type="button" style={styles.button} disabled={busy} onClick={createGuided}>
          Create guided subtask…
        </button>
        <button type="button" style={styles.button} disabled={busy} onClick={publishBrief}>
          Publish context brief…
        </button>
      </div>

      {pending && (
        <div style={styles.preview} aria-label="Write preview">
          <strong style={styles.title}>Preview — nothing sent yet</strong>
          <pre style={styles.pre}>{pending.preview}</pre>
          <div style={styles.row}>
            <button type="button" style={styles.confirm} disabled={busy} onClick={() => void confirm()}>
              Confirm and send
            </button>
            <button type="button" style={styles.button} disabled={busy} onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {message && <p style={styles.warn}>{message}</p>}
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: { border: "1px solid #DFE1E6", borderRadius: 8, padding: 16, background: "#FFFFFF", marginBottom: 12 },
  title: { fontSize: 15, color: "#172B4D" },
  sub: { fontSize: 12, fontWeight: 600, color: "#5E6C84", marginTop: 10 },
  text: { fontSize: 13, lineHeight: 1.5, margin: "6px 0" },
  meta: { fontSize: 11, color: "#5E6C84" },
  list: { margin: "6px 0", paddingLeft: 18 },
  item: { fontSize: 13, lineHeight: 1.5, marginBottom: 6 },
  code: { fontSize: 11, color: "#172B4D", background: "#F4F5F7", padding: "2px 4px", borderRadius: 3 },
  warn: { fontSize: 13, color: "#974F0C", margin: "8px 0" },
  row: { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 8 },
  button: { fontSize: 12, padding: "6px 10px", border: "1px solid #DFE1E6", borderRadius: 4, background: "#F4F5F7", cursor: "pointer" },
  confirm: { fontSize: 12, padding: "6px 10px", border: "1px solid #0052CC", borderRadius: 4, background: "#0052CC", color: "#FFFFFF", cursor: "pointer" },
  select: { fontSize: 12, marginLeft: 6, padding: "3px 4px" },
  preview: { marginTop: 12, padding: 10, border: "1px solid #FFAB00", borderRadius: 6, background: "#FFFAE6" },
  pre: { fontSize: 11, whiteSpace: "pre-wrap", margin: "6px 0", maxHeight: 220, overflow: "auto" },
};

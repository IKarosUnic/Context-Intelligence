import { useCallback, useEffect, useState } from "react";
import {
  applyConfluenceSectionPatch,
  applyPromoteComment,
  applyRemediation,
  fetchDiscovery,
  previewConfluenceSectionPatch,
  previewPromoteComment,
  previewRemediation,
  type CommentDecisionView,
  type ContradictionView,
  type DirectEditResultView,
  type DiscoveryView,
} from "./context";

function opKey(kind: string, issueKey: string, seed: string): string {
  const slug = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `rm:${kind}:${issueKey}:${slug.length === 0 ? "op" : slug}`;
}

interface Pending {
  input: Record<string, unknown>;
  preview: string;
}

/**
 * L8: hidden context, normative contradictions and one-click remediation.
 * A write is never sent from the preview: the user confirms it first.
 */
export function DiscoveryPanel({ issueKey }: { issueKey: string }) {
  const [data, setData] = useState<DiscoveryView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"hidden" | "contradictions" | "decisions">("hidden");
  const [pending, setPending] = useState<Pending | null>(null);
  const [patchPending, setPatchPending] = useState<{
    pageId: string;
    operationKey: string;
    targetBlockHash: string;
    replacementText: string;
    evidenceIds: string[];
    result: DirectEditResultView;
  } | null>(null);
  const [promotePending, setPromotePending] = useState<{
    decision: CommentDecisionView;
    operationKey: string;
    result: DirectEditResultView;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (issueKey.length === 0) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchDiscovery(issueKey)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("The hidden context check failed.");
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
  }, [issueKey, reloadKey]);

  const askPreview = useCallback(
    async (input: Record<string, unknown>) => {
      setBusy(true);
      setMessage(null);
      try {
        const result = await previewRemediation(input);
        if (!result.ok || result.preview === undefined) {
          setMessage(`Preview refused: ${result.reason ?? "INVALID_INPUT"}.`);
          setPending(null);
          return;
        }
        setPending({ input, preview: result.preview });
      } catch {
        setMessage("The preview failed.");
      } finally {
        setBusy(false);
      }
    },
    [],
  );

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
        setReloadKey((value) => value + 1);
      }
    } catch {
      setMessage("The write failed. Nothing changed.");
    } finally {
      setBusy(false);
    }
  }, [pending]);

  if (issueKey.length === 0) {
    return null;
  }

  const contradictions = data?.contradictions ?? [];
  const discovery = data?.discovery ?? [];
  const commentDecisions = data?.commentDecisions ?? [];

  const askPromoteDecision = async (decision: CommentDecisionView) => {
    const operationKey = `rm:promote:${issueKey}:${decision.id}`;
    setBusy(true);
    setMessage(null);
    try {
      const result = await previewPromoteComment({
        issueKey,
        decisionId: decision.id,
        pageId: decision.targetPageId,
        operationKey,
      });
      if (!result.ok) {
        setMessage(
          result.reason === "ALREADY_PRESENT"
            ? "Esta decisión ya estaba insertada en Confluence."
            : `Preview rechazado: ${result.reason ?? "READ_FAILED"}.`,
        );
        setPromotePending(null);
        return;
      }
      setPromotePending({ decision, operationKey, result });
    } catch {
      setMessage("No se pudo generar la vista previa para promover la decisión.");
    } finally {
      setBusy(false);
    }
  };

  const confirmPromoteDecision = async () => {
    if (!promotePending) return;
    setBusy(true);
    try {
      const res = await applyPromoteComment({
        issueKey,
        decisionId: promotePending.decision.id,
        pageId: promotePending.decision.targetPageId,
        operationKey: promotePending.operationKey,
        approved: true,
      });
      setMessage(
        res.ok
          ? res.idempotent
            ? "Esta decisión ya había sido promovida."
            : `Decisión insertada en Confluence page:${promotePending.decision.targetPageId} (v${res.versionNumber ?? "?"}).`
          : res.reason === "ALREADY_PRESENT"
            ? "Esta decisión ya estaba insertada en Confluence."
            : `Error: ${res.reason ?? "WRITE_FAILED"}.`,
      );
      setPromotePending(null);
      if (res.ok) setReloadKey((v) => v + 1);
    } catch {
      setMessage("No se pudo insertar la decisión en Confluence.");
    } finally {
      setBusy(false);
    }
  };

  const createSubtask = (contradiction: ContradictionView) => {
    const summary = `Clarify contradiction: ${contradiction.subject}`.slice(0, 200);
    const description = [
      `Two sources disagree on "${contradiction.subject}".`,
      `A (${contradiction.sourceA.sourceId}#${contradiction.sourceA.blockHash}): ${contradiction.sourceA.text}`,
      `B (${contradiction.sourceB.sourceId}#${contradiction.sourceB.blockHash}): ${contradiction.sourceB.text}`,
      "Confirm which statement is current and update the stale source.",
    ].join("\n");
    void askPreview({
      kind: "createSubtask",
      issueKey,
      operationKey: opKey("createSubtask", issueKey, summary),
      summary,
      description,
    });
  };

  const postNote = (contradiction: ContradictionView) => {
    const note = [
      `Context impact: ${contradiction.reason}`,
      `A: ${contradiction.sourceA.sourceId}#${contradiction.sourceA.blockHash}`,
      `B: ${contradiction.sourceB.sourceId}#${contradiction.sourceB.blockHash}`,
    ].join("\n");
    void askPreview({
      kind: "postNote",
      issueKey,
      operationKey: opKey("postNote", issueKey, note),
      note,
    });
  };

  const askPatchConfluence = async (contradiction: ContradictionView) => {
    const pageId = /^page:(\d+)$/.exec(contradiction.sourceB.sourceId)?.[1];
    if (!pageId) return;
    const operationKey = opKey("patchPage", issueKey, `${pageId}:${contradiction.sourceB.blockHash}`);
    const evidenceIds = [
      `${contradiction.sourceA.sourceId}#${contradiction.sourceA.blockHash}`,
      `${contradiction.sourceB.sourceId}#${contradiction.sourceB.blockHash}`,
    ];
    setBusy(true);
    setMessage(null);
    try {
      const result = await previewConfluenceSectionPatch({
        pageId,
        operationKey,
        targetBlockHash: contradiction.sourceB.blockHash,
        replacementText: contradiction.sourceA.text,
        evidenceIds,
      });
      if (!result.ok) {
        setMessage(`Patch preview refused: ${result.reason ?? "READ_FAILED"}.`);
        setPatchPending(null);
        return;
      }
      setPatchPending({
        pageId,
        operationKey,
        targetBlockHash: contradiction.sourceB.blockHash,
        replacementText: contradiction.sourceA.text,
        evidenceIds,
        result,
      });
    } catch {
      setMessage("The Confluence patch preview failed.");
    } finally {
      setBusy(false);
    }
  };

  const confirmPatch = async () => {
    if (!patchPending) return;
    setBusy(true);
    try {
      const res = await applyConfluenceSectionPatch({
        pageId: patchPending.pageId,
        operationKey: patchPending.operationKey,
        targetBlockHash: patchPending.targetBlockHash,
        replacementText: patchPending.replacementText,
        evidenceIds: patchPending.evidenceIds,
        approved: true,
      });
      setMessage(
        res.ok
          ? res.idempotent
            ? "This Confluence patch was already applied."
            : `Confluence page:${patchPending.pageId} updated to v${res.versionNumber ?? "?"}.`
          : `Patch refused: ${res.reason ?? "WRITE_FAILED"}.`,
      );
      setPatchPending(null);
      if (res.ok) setReloadKey((v) => v + 1);
    } catch {
      setMessage("The Confluence patch failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={styles.card} aria-label="Discovered context">
      <strong style={styles.title}>Hidden context</strong>
      <p style={styles.note}>
        Suggested, not confirmed. Each lead cites the blocks that matched.
      </p>

      <div style={styles.tabs} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "hidden"}
          style={tab === "hidden" ? styles.tabActive : styles.tab}
          onClick={() => setTab("hidden")}
        >
          Discovered context ({discovery.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "contradictions"}
          style={tab === "contradictions" ? styles.tabActive : styles.tab}
          onClick={() => setTab("contradictions")}
        >
          Contradictions ({contradictions.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "decisions"}
          style={tab === "decisions" ? styles.tabActive : styles.tab}
          onClick={() => setTab("decisions")}
        >
          Decisiones en comentarios ({commentDecisions.length})
        </button>
      </div>

      {loading && <p style={styles.state}>Looking for unlinked context…</p>}
      {!loading && error && <p style={styles.warn}>{error}</p>}
      {!loading && data?.degradedReason && (
        <p style={styles.warn}>{data.degradedReason}</p>
      )}

      {!loading && data && (
        <>
          <p style={styles.note}>
            Checked {data.checkedAt}. Pages read as you: {data.candidatesChecked}.
            {data.candidatesSkipped > 0
              ? ` Not readable or empty: ${data.candidatesSkipped}.`
              : ""}
          </p>

          {tab === "hidden" && (
            <>
              {discovery.length === 0 && (
                <p style={styles.state}>No unlinked page is a strong match.</p>
              )}
              {discovery.map((match) => (
                <article key={match.sourceId} style={styles.item}>
                  <a href={match.url} target="_blank" rel="noreferrer" style={styles.link}>
                    {match.title || match.sourceId}
                  </a>
                  <div style={styles.meta}>
                    Score {match.score.toFixed(2)} · {match.sourceId}
                  </div>
                  <div style={styles.terms}>
                    {match.matchedTerms.map((term) => (
                      <span key={term} style={styles.term}>
                        {term}
                      </span>
                    ))}
                  </div>
                  <ul style={styles.evidenceList}>
                    {match.evidence.map((hit) => (
                      <li key={`${hit.sourceId}#${hit.blockHash}`}>
                        <code style={styles.blockId}>
                          {hit.sourceId}#{hit.blockHash}
                        </code>
                        <div style={styles.meta}>
                          {hit.headingPath.length === 0
                            ? "Document body"
                            : hit.headingPath.join(" / ")}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    style={styles.button}
                    disabled={busy || match.url.length === 0}
                    onClick={() =>
                      void askPreview({
                        kind: "linkSource",
                        issueKey,
                        operationKey: opKey("linkSource", issueKey, `${match.sourceId}:${match.title}`),
                        sourceId: match.sourceId,
                        sourceUrl: match.url,
                        sourceTitle: match.title || match.sourceId,
                      })
                    }
                  >
                    Link this source…
                  </button>
                </article>
              ))}
            </>
          )}

          {tab === "contradictions" && (
            <>
              {contradictions.length === 0 && (
                <p style={styles.state}>No direct contradiction between two sources.</p>
              )}
              {contradictions.map((hit) => (
                <article key={hit.id} style={styles.item}>
                  <strong style={styles.contraTitle}>
                    {hit.kind} · {hit.subject}
                  </strong>
                  <p style={styles.text}>{hit.reason}</p>
                  <div style={styles.sideBySide}>
                    <Side label="Source A" side={hit.sourceA} />
                    <Side label="Source B" side={hit.sourceB} />
                  </div>
                  <div style={styles.row}>
                    <button
                      type="button"
                      style={styles.button}
                      disabled={busy}
                      onClick={() => createSubtask(hit)}
                    >
                      Create QA subtask…
                    </button>
                    <button
                      type="button"
                      style={styles.button}
                      disabled={busy}
                      onClick={() => postNote(hit)}
                    >
                      Post impact note…
                    </button>
                    {/^page:\d+$/.test(hit.sourceB.sourceId) && (
                      <button
                        type="button"
                        style={styles.button}
                        disabled={busy}
                        onClick={() => void askPatchConfluence(hit)}
                      >
                        Patch Source B to match A…
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </>
          )}

          {tab === "decisions" && (
            <>
              {commentDecisions.length === 0 && (
                <p style={styles.state}>
                  No se detectaron decisiones normativas en los comentarios accesibles.
                  {typeof data.commentsRead === "number" ? ` (Comentarios leídos: ${data.commentsRead})` : ""}
                </p>
              )}
              {commentDecisions.map((dec) => (
                <article key={dec.id} style={styles.item}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: "2px 6px",
                        borderRadius: 999,
                        background: dec.kind === "contradicts" ? "#FFEBE6" : "#DEEBFF",
                        color: dec.kind === "contradicts" ? "#BF2600" : "#0747A6",
                      }}
                    >
                      {dec.kind === "contradicts" ? "Contradice" : "Amplía"}
                    </span>
                    <strong style={{ fontSize: 12.5, color: "#172B4D" }}>{dec.subject}</strong>
                  </div>
                  <p style={styles.text}>{dec.text}</p>
                  <div style={styles.meta}>
                    {dec.author ?? "usuario"} · {dec.createdAt} · Destino: {dec.targetPageSourceId}
                    {dec.targetHeadingPath.length > 0 ? ` (${dec.targetHeadingPath.join(" / ")})` : ""}
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <code style={styles.blockId}>{dec.evidenceIds.join(", ")}</code>
                  </div>
                  <div style={styles.row}>
                    <button
                      type="button"
                      style={styles.button}
                      disabled={busy}
                      onClick={() => void askPromoteDecision(dec)}
                    >
                      Promover a Confluence…
                    </button>
                  </div>
                </article>
              ))}
            </>
          )}

          {promotePending && (
            <div style={styles.preview} aria-label="Promote comment decision preview">
              <strong style={styles.title}>
                Vista previa — Promover decisión a page:{promotePending.decision.targetPageId} (nada enviado aún)
              </strong>
              {promotePending.result.diffSegments ? (
                <div style={{ fontSize: 11, lineHeight: 1.5, margin: "6px 0", whiteSpace: "pre-wrap" }}>
                  {promotePending.result.diffSegments.map((seg, i) => (
                    <span
                      key={i}
                      style={
                        seg.status === "added"
                          ? { background: "#E3FCEF", color: "#006644" }
                          : undefined
                      }
                    >
                      {seg.value}
                    </span>
                  ))}
                </div>
              ) : (
                <pre style={styles.pre}>{promotePending.result.preview}</pre>
              )}
              <div style={styles.row}>
                <button
                  type="button"
                  style={styles.confirm}
                  disabled={busy}
                  onClick={() => void confirmPromoteDecision()}
                >
                  Confirmar e insertar en Confluence
                </button>
                <button
                  type="button"
                  style={styles.button}
                  disabled={busy}
                  onClick={() => setPromotePending(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {patchPending && (
            <div style={styles.preview} aria-label="Confluence patch preview">
              <strong style={styles.title}>Confluence patch preview — nothing sent yet</strong>
              {patchPending.result.diffSegments ? (
                <div style={{ fontSize: 11, lineHeight: 1.5, margin: "6px 0", whiteSpace: "pre-wrap" }}>
                  {patchPending.result.diffSegments.map((seg, i) => (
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
                <pre style={styles.pre}>{patchPending.result.preview}</pre>
              )}
              <div style={styles.row}>
                <button
                  type="button"
                  style={styles.confirm}
                  disabled={busy}
                  onClick={() => void confirmPatch()}
                >
                  Confirm &amp; patch page
                </button>
                <button
                  type="button"
                  style={styles.button}
                  disabled={busy}
                  onClick={() => setPatchPending(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {pending && (
            <div style={styles.preview} aria-label="Remediation preview">
              <strong style={styles.title}>Preview — nothing sent yet</strong>
              <pre style={styles.pre}>{pending.preview}</pre>
              <div style={styles.row}>
                <button
                  type="button"
                  style={styles.confirm}
                  disabled={busy}
                  onClick={() => void confirm()}
                >
                  Confirm and send
                </button>
                <button
                  type="button"
                  style={styles.button}
                  disabled={busy}
                  onClick={() => setPending(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {message && <p style={styles.warn}>{message}</p>}
        </>
      )}
    </section>
  );
}

function Side({
  label,
  side,
}: {
  label: string;
  side: ContradictionView["sourceA"];
}) {
  return (
    <div style={styles.side}>
      <div style={styles.sideLabel}>{label}</div>
      <div style={styles.meta}>{side.sourceId}</div>
      <p style={styles.text}>{side.text}</p>
      <code style={styles.blockId}>
        {side.sourceId}#{side.blockHash}
      </code>
      <div style={styles.meta}>
        {side.headingPath.length === 0 ? "Document body" : side.headingPath.join(" / ")}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: {
    border: "1px solid #DFE1E6",
    borderRadius: "8px",
    padding: "16px",
    background: "#FFFFFF",
    marginBottom: "12px",
  },
  title: { fontSize: "15px", color: "#172B4D" },
  state: { fontSize: "13px", color: "#5E6C84" },
  note: { fontSize: "12px", color: "#5E6C84", lineHeight: 1.5, margin: "6px 0" },
  warn: { fontSize: "13px", color: "#974F0C", margin: "8px 0" },
  text: { fontSize: "13px", lineHeight: 1.5, margin: "6px 0" },
  tabs: { display: "flex", gap: "6px", margin: "10px 0" },
  tab: {
    fontSize: "12px",
    padding: "6px 10px",
    border: "1px solid #DFE1E6",
    borderRadius: "4px",
    background: "#FFFFFF",
    cursor: "pointer",
  },
  tabActive: {
    fontSize: "12px",
    padding: "6px 10px",
    border: "1px solid #0052CC",
    borderRadius: "4px",
    background: "#E9F2FF",
    cursor: "pointer",
  },
  item: {
    borderTop: "1px solid #DFE1E6",
    paddingTop: "10px",
    marginTop: "10px",
  },
  contraTitle: { fontSize: "13px", color: "#BF2600" },
  link: { fontSize: "13px", color: "#0052CC" },
  meta: { fontSize: "11px", color: "#5E6C84" },
  terms: { display: "flex", flexWrap: "wrap", gap: "4px", margin: "6px 0" },
  term: {
    fontSize: "11px",
    color: "#172B4D",
    background: "#F4F5F7",
    padding: "2px 6px",
    borderRadius: "10px",
  },
  evidenceList: { margin: "6px 0", paddingLeft: "18px" },
  blockId: {
    fontSize: "11px",
    color: "#172B4D",
    background: "#F4F5F7",
    padding: "2px 4px",
    borderRadius: "3px",
  },
  sideBySide: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" },
  side: { border: "1px solid #DFE1E6", borderRadius: "6px", padding: "8px" },
  sideLabel: { fontSize: "11px", fontWeight: 600, color: "#5E6C84" },
  row: { display: "flex", gap: "8px", marginTop: "10px" },
  button: {
    fontSize: "12px",
    padding: "6px 10px",
    border: "1px solid #DFE1E6",
    borderRadius: "4px",
    background: "#F4F5F7",
    cursor: "pointer",
  },
  confirm: {
    fontSize: "12px",
    padding: "6px 10px",
    border: "1px solid #0052CC",
    borderRadius: "4px",
    background: "#0052CC",
    color: "#FFFFFF",
    cursor: "pointer",
  },
  preview: {
    marginTop: "12px",
    padding: "10px",
    border: "1px solid #FFAB00",
    borderRadius: "6px",
    background: "#FFFAE6",
  },
  pre: {
    fontSize: "11px",
    whiteSpace: "pre-wrap",
    margin: "6px 0",
    maxHeight: "200px",
    overflow: "auto",
  },
};

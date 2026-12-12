import { useState } from "react";
import { saveCodeIndex } from "./context";

/**
 * P1: load the compact code index once per site.
 * Accepts `{ modules: [{ path, symbols }] }` or a Graphify graph
 * (`{ nodes: [{ id, label, source_file }] }`). Invalid paths are dropped.
 */
export function CodeIndexPanel() {
  const [raw, setRaw] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const parsed: unknown = JSON.parse(raw);
      const result = await saveCodeIndex(parsed);
      setMessage(
        result.ok
          ? `Saved ${result.modules ?? 0} modules${result.dropped ? `; ${result.dropped} entries dropped` : ""}.`
          : `Not saved: ${result.reason ?? "INVALID_INDEX"}.`,
      );
    } catch {
      setMessage("Not saved: the file is not valid JSON.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={styles.card} aria-label="Code index">
      <strong style={styles.title}>Code index (Graphify export)</strong>
      <p style={styles.note}>
        Paste a compact module/symbol export or a Graphify graph. The issue panel
        and Rovo use it to name related modules. Paths not in the index are never shown.
      </p>
      <textarea
        value={raw}
        onChange={(event) => setRaw(event.target.value)}
        rows={6}
        style={styles.textarea}
        placeholder='{"modules":[{"path":"src/core/ingest.ts","symbols":["ingestJiraIssue"]}]}'
      />
      <div style={styles.row}>
        <button type="button" style={styles.button} disabled={busy || raw.trim().length === 0} onClick={() => void save()}>
          Save code index
        </button>
        {message && <span style={styles.note}>{message}</span>}
      </div>
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: { border: "1px solid #DFE1E6", borderRadius: 8, padding: 16, background: "#FFFFFF", marginTop: 16 },
  title: { fontSize: 15, color: "#172B4D" },
  note: { fontSize: 12, color: "#5E6C84", lineHeight: 1.5, margin: "6px 0" },
  textarea: { width: "100%", fontSize: 12, fontFamily: "monospace", padding: 8, borderRadius: 4, border: "1px solid #DFE1E6" },
  row: { display: "flex", gap: 8, alignItems: "center", marginTop: 8 },
  button: { fontSize: 12, padding: "6px 10px", border: "1px solid #DFE1E6", borderRadius: 4, background: "#F4F5F7", cursor: "pointer" },
};

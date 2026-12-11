import { useEffect, useState } from "react";
import {
  fetchHealth,
  readableLabel,
  type HealthResponse,
  type Surface,
} from "./health";

interface HealthCardProps {
  surface: Surface;
  title: string;
}

/**
 * Task 1 health card. Renders exactly what the resolver returned.
 * States: loading -> operational (with evidence fields) or error.
 * There is no context analysis in Task 1; this card must not imply any.
 */
export function HealthCard({ surface, title }: HealthCardProps) {
  const [data, setData] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchHealth(surface)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not reach the Context Intelligence backend.",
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
  }, [surface]);

  return (
    <main style={styles.page}>
      <h1 style={styles.h1}>{title}</h1>
      <p style={styles.sub}>Task 1 foundation check — no context analysis yet.</p>

      {loading && <p style={styles.state}>Checking app status…</p>}

      {!loading && error && (
        <section style={styles.card} aria-label="App status error">
          <strong style={styles.bad}>Not operational</strong>
          <p style={styles.text}>{error}</p>
          <p style={styles.text}>
            Evidence: the backend resolver did not return a valid health
            response. No readiness claim is made.
          </p>
        </section>
      )}

      {!loading && data && (
        <section style={styles.card} aria-label="App status">
          <strong style={styles.good}>Operational</strong>
          <p style={styles.text}>{data.message}</p>
          <dl style={styles.list}>
            <div style={styles.row}>
              <dt style={styles.term}>App</dt>
              <dd style={styles.desc}>{data.app}</dd>
            </div>
            <div style={styles.row}>
              <dt style={styles.term}>Phase</dt>
              <dd style={styles.desc}>{data.phase}</dd>
            </div>
            <div style={styles.row}>
              <dt style={styles.term}>Surface</dt>
              <dd style={styles.desc}>{data.surface}</dd>
            </div>
            <div style={styles.row}>
              <dt style={styles.term}>Issue</dt>
              <dd style={styles.desc}>{data.issueKey ?? "—"}</dd>
            </div>
            <div style={styles.row}>
              <dt style={styles.term}>Identity mode</dt>
              <dd style={styles.desc}>{data.identityMode}</dd>
            </div>
            <div style={styles.row}>
              <dt style={styles.term}>Issue readable</dt>
              <dd style={styles.desc}>{readableLabel(data.jiraReadable)}</dd>
            </div>
            <div style={styles.row}>
              <dt style={styles.term}>Checked at</dt>
              <dd style={styles.desc}>{data.checkedAt}</dd>
            </div>
          </dl>
          <p style={styles.note}>
            Evidence basis: live backend resolver response shown above.
            Contextual Readiness scoring arrives in a later task and will
            cite source evidence for every finding.
          </p>
        </section>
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
  },
  good: { color: "#006644", fontSize: "15px" },
  bad: { color: "#BF2600", fontSize: "15px" },
  text: { fontSize: "14px", lineHeight: 1.5, margin: "8px 0" },
  list: { margin: "12px 0 0 0" },
  row: {
    display: "flex",
    gap: "12px",
    padding: "6px 0",
    borderTop: "1px solid #F4F5F7",
  },
  term: { flex: "0 0 150px", fontSize: "13px", color: "#5E6C84", margin: 0 },
  desc: { flex: 1, fontSize: "13px", margin: 0 },
  note: { fontSize: "12px", color: "#5E6C84", lineHeight: 1.5, marginTop: "12px" },
};

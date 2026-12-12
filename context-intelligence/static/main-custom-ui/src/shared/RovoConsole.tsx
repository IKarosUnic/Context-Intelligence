import { useEffect, useState } from "react";
import { fetchRecoveryStatus, type RecoveryStatusView } from "./context";
import {
  SANDBOX_ROVO_TOOLS,
  runSandboxRovoTool,
  type SandboxRovoTool,
  type SandboxToolRun,
} from "./sandbox";

const pre: React.CSSProperties = {
  fontSize: 11,
  lineHeight: 1.45,
  background: "#F4F5F7",
  border: "1px solid #DFE1E6",
  borderRadius: 6,
  padding: 8,
  overflowX: "auto",
  maxHeight: 260,
  margin: "6px 0",
};

/**
 * L6: local Rovo/MCP console. Shows the exact JSON request and the structured
 * response for each deterministic tool, over sandbox data only.
 */
export function RovoConsole() {
  const [tool, setTool] = useState<SandboxRovoTool>("get-issue-context-brief");
  const [run, setRun] = useState<SandboxToolRun | null>(null);

  return (
    <section
      aria-label="Rovo MCP console"
      style={{ border: "1px dashed #974F0C", borderRadius: 8, padding: 12, marginBottom: 12, background: "#FFFAE6" }}
    >
      <strong style={{ fontSize: 14 }}>Rovo / MCP console (sandbox data — not verified evidence)</strong>
      <p style={{ fontSize: 12 }}>
        The four read-only tools run on the demo dataset. The JSON below is the payload Rovo receives and the
        structured answer it gets back, with the evidence ids it may cite.
      </p>
      <label style={{ fontSize: 12 }}>
        Tool{" "}
        <select
          value={tool}
          onChange={(event) => {
            setTool(event.target.value as SandboxRovoTool);
            setRun(null);
          }}
          style={{ fontSize: 13, padding: "6px 8px", borderRadius: 6, border: "1px solid #DFE1E6" }}
        >
          {SANDBOX_ROVO_TOOLS.map((item) => (
            <option key={item.name} value={item.name}>
              {item.label} ({item.name})
            </option>
          ))}
        </select>
      </label>{" "}
      <button
        type="button"
        onClick={() => setRun(runSandboxRovoTool(tool))}
        style={{ fontSize: 13, padding: "6px 12px", borderRadius: 4, border: "1px solid #DFE1E6", background: "#fff", cursor: "pointer" }}
      >
        Run tool
      </button>
      {run && (
        <>
          <p style={{ fontSize: 12, margin: "10px 0 0 0" }}>Request payload</p>
          <pre style={pre}>{JSON.stringify(run.request, null, 2)}</pre>
          <p style={{ fontSize: 12, margin: "10px 0 0 0" }}>Response</p>
          <pre style={pre}>{JSON.stringify(run.response, null, 2)}</pre>
          <p style={{ fontSize: 12, margin: "6px 0 0 0" }}>
            Evidence ids: {run.evidenceIds.length === 0 ? "none" : run.evidenceIds.join(", ")}
          </p>
        </>
      )}
    </section>
  );
}

/** L6: storage and recovery-queue line. Counts only, no row content. */
export function RecoveryLine() {
  const [status, setStatus] = useState<RecoveryStatusView | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchRecoveryStatus()
      .then((value) => {
        if (!cancelled) setStatus(value);
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <p style={{ fontSize: 12, color: "#5E6C84" }} aria-label="Storage and recovery status">
      Storage: {status === null ? "not checked" : status.storageOk ? "consistent" : "unavailable"}
      {status !== null && status.storageOk
        ? ` · Recovery queue: ${status.dlqPending} pending, ${status.dlqExhausted} exhausted.`
        : "."}
    </p>
  );
}

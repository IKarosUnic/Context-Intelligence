import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "@dagrejs/dagre";
import type { BlastView, BlockDiffView, BriefView } from "./context";
import {
  simulateWhatIfDownstream,
  type WhatIfNodeRisk,
  type WhatIfSimulationResult,
} from "../../../../src/core/impact";
import {
  NODE_KIND_META,
  NODE_STATUS_META,
  buildGuidedWorkflowSteps,
  downloadContextDiagramHtml,
  resolveProfileLabel,
  safeHttpsUrl,
  truncateText,
  type DiagramEdge,
  type DiagramNode,
  type DiagramNodeStatus,
  type WorkflowStep,
} from "./exportContextDiagram";
import { SANDBOX_NODES, SANDBOX_EDGES, runSandboxSimulation } from "./sandbox";

const ROLE_LABEL: Record<string, string> = {
  developer: "Dev",
  "tech-lead": "Tech Lead",
  qa: "QA",
  pm: "PM",
};
const LEVELS = ["CRITICAL", "IMPORTANT", "INFORMATIVE", "ARCHIVED"] as const;

export function HumanBar(props: {
  role: string;
  setRole: (v: string) => void;
  fam: string;
  setFam: (v: string) => void;
  density: string;
  setDensity: (v: string) => void;
  enabled: boolean;
  setEnabled: (v: boolean) => void;
}) {
  const sel = {
    fontSize: 13,
    padding: "6px 8px",
    borderRadius: 6,
    border: "1px solid #DFE1E6",
    background: "#FFFFFF",
    color: "#172B4D",
  } as React.CSSProperties;
  return (
    <div
      style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}
      aria-label="Human context"
    >
      <label style={{ fontSize: 12, color: "#42526E" }}>
        Perspective{" "}
        <select style={sel} value={props.role} onChange={(e) => props.setRole(e.target.value)}>
          {Object.entries(ROLE_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label style={{ fontSize: 12, color: "#42526E" }}>
        Familiarity{" "}
        <select style={sel} value={props.fam} onChange={(e) => props.setFam(e.target.value)}>
          <option value="onboarding">Onboarding</option>
          <option value="working">Working</option>
          <option value="deep-specialist">Specialist</option>
        </select>
      </label>
      <label style={{ fontSize: 12, color: "#42526E" }}>
        Density{" "}
        <select style={sel} value={props.density} onChange={(e) => props.setDensity(e.target.value)}>
          <option value="brief-first">Resumen</option>
          <option value="technical-full">Técnico</option>
        </select>
      </label>
      <label style={{ fontSize: 12, color: "#42526E" }}>
        <input
          type="checkbox"
          checked={props.enabled}
          onChange={(e) => props.setEnabled(e.target.checked)}
        />{" "}
        Profile on
      </label>
    </div>
  );
}

type SelectionState = { kind: "node"; id: string } | { kind: "edge"; id: string } | null;

export interface CausalTracerProps {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  workflowSteps?: WorkflowStep[];
  role?: string;
  familiarity?: string;
  issueKey?: string;
  checkedAt?: string;
  lastCheckedAt?: string | null;
  isSandbox?: boolean;
  blast?: BlastView | null;
  suppressed: number;
  allowInlineGraph?: boolean;
  defaultViewMode?: "workflow" | "graph";
  onOpenFullscreenGraph?: () => void;
  isModalFullscreen?: boolean;
}

const FONT_SANS =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FONT_MONO = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

function StatusBadge({ status }: { status: DiagramNodeStatus }) {
  const m = NODE_STATUS_META[status];
  return (
    <span
      style={{
        display: "inline-block",
        fontSize: 10,
        fontWeight: 600,
        padding: "2px 8px",
        borderRadius: 999,
        background: m.bg,
        color: m.fg,
        border: `1px solid ${m.border}`,
        lineHeight: 1.3,
      }}
    >
      {m.label}
    </span>
  );
}

export function humanChangeLabel(raw?: string): string {
  switch (raw) {
    case "requirementChanged":
    case "requirementChange":
      return "Requisito modificado en Confluence";
    case "temporalDrift":
      return "Deriva temporal detectada";
    case "contextChanged":
      return "Contexto actualizado";
    case "contextAdded":
      return "Nuevo contexto añadido";
    case "cosmetic":
      return "Cambio cosmético";
    case "outdatedDocument":
      return "Documento desactualizado";
    case "missingDocument":
      return "Especificación faltante";
    case "brokenLink":
      return "Enlace roto";
    case "closedDependency":
      return "Dependencia cerrada";
    case "noOwner":
      return "Sin responsable asignado";
    case "contradiction":
      return "Contradicción normativa";
    default:
      return raw ? raw : "Actualización de contexto";
  }
}

export function shortEdgeLabel(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("contradic")) return "Contradice";
  if (lower.includes("block") || lower.includes("broken") || lower.includes("closed")) return "Bloquea";
  if (lower.includes("restrict")) return "Restringido";
  if (lower.includes("impact") || lower.includes("downstream")) return "Impacta";
  if (
    lower.includes("requirement") ||
    lower.includes("changed") ||
    lower.includes("added") ||
    lower.includes("drift") ||
    lower.includes("outdated")
  ) {
    return "Cambio";
  }
  return truncateText(raw, 12);
}

const FLOW_NODE_WIDTH = 165;
const FLOW_NODE_HEIGHT = 96;

type ContextFlowNodeData = {
  diagramNode: DiagramNode;
  selected: boolean;
  dimmed: boolean;
  whatIfRisk?: WhatIfNodeRisk;
};

type ContextFlowNodeType = Node<ContextFlowNodeData, "contextNode">;

const WHAT_IF_META: Record<
  WhatIfNodeRisk,
  { label: string; border: string; bg: string; fg: string }
> = {
  origin: { label: "Simulado", border: "#6554C0", bg: "#EAE6FF", fg: "#403294" },
  drift_risk: { label: "Riesgo deriva", border: "#FF8B00", bg: "#FFFAE6", fg: "#974F0C" },
  blocked_risk: { label: "Bloqueo", border: "#DE350B", bg: "#FFEBE6", fg: "#BF2600" },
};

function ContextFlowNode({ data }: NodeProps<ContextFlowNodeType>) {
  const n = data.diagramNode;
  const kindMeta = NODE_KIND_META[n.kind];
  const statusMeta = NODE_STATUS_META[n.status];
  const riskMeta = data.whatIfRisk ? WHAT_IF_META[data.whatIfRisk] : null;
  const displayLabel = n.restricted ? "Restricted source" : truncateText(n.label, 38);
  const subText = n.restricted
    ? `${n.suppressedCount ?? 1} oculto(s) vía asUser()`
    : truncateText(
        n.blockHash
          ? `${n.sourceId ?? n.id}#${n.blockHash.slice(0, 6)}`
          : n.sourceId || n.hash?.slice(0, 10) || n.id,
        22,
      );

  return (
    <div
      style={{
        width: FLOW_NODE_WIDTH,
        minHeight: FLOW_NODE_HEIGHT,
        borderRadius: 6,
        background: riskMeta ? riskMeta.bg : data.selected ? "#FFFFFF" : kindMeta.surface,
        border: `${riskMeta || data.selected ? 2 : 1.2}px ${n.restricted ? "dashed" : "solid"} ${
          riskMeta ? riskMeta.border : data.selected ? "#0052CC" : kindMeta.border
        }`,
        borderLeft: `4px solid ${riskMeta ? riskMeta.border : kindMeta.accent}`,
        padding: "7px 8px",
        boxSizing: "border-box",
        opacity: data.dimmed ? 0.35 : 1,
        fontFamily: FONT_SANS,
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 4,
        wordBreak: "break-word",
        overflowWrap: "anywhere",
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: kindMeta.accent, width: 7, height: 7, border: "1px solid #FFFFFF" }}
      />
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 4, flexWrap: "wrap" }}>
        <span style={{ fontSize: 8.5, fontWeight: 700, color: kindMeta.accent, letterSpacing: 0.2 }}>
          {kindMeta.label.toUpperCase()}
        </span>
        <span
          style={{
            fontSize: 8,
            fontWeight: 600,
            padding: "1px 5px",
            borderRadius: 999,
            background: riskMeta ? riskMeta.bg : statusMeta.bg,
            color: riskMeta ? riskMeta.fg : statusMeta.fg,
            border: `1px solid ${riskMeta ? riskMeta.border : statusMeta.border}`,
            whiteSpace: "nowrap",
          }}
        >
          {riskMeta ? riskMeta.label : statusMeta.label}
        </span>
      </div>
      <div
        style={{
          fontSize: 11,
          fontWeight: 600,
          lineHeight: 1.25,
          color: "#172B4D",
          wordBreak: "break-word",
          overflowWrap: "anywhere",
        }}
        title={n.restricted ? "Restricted source" : n.label}
      >
        {displayLabel}
      </div>
      <div
        style={{
          fontSize: 8.5,
          fontFamily: FONT_MONO,
          color: "#5E6C84",
          wordBreak: "break-all",
        }}
      >
        {subText}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        style={{ background: kindMeta.accent, width: 7, height: 7, border: "1px solid #FFFFFF" }}
      />
    </div>
  );
}

const NODE_TYPES = { contextNode: ContextFlowNode };

function buildReactFlowGraph(
  nodes: DiagramNode[],
  edges: DiagramEdge[],
  selection: SelectionState,
  connectedNodeIds: Set<string>,
  whatIfSimulation: WhatIfSimulationResult | null,
): { flowNodes: ContextFlowNodeType[]; flowEdges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: "LR",
    nodesep: 55,
    ranksep: 75,
    marginx: 24,
    marginy: 24,
  });

  for (const n of nodes) {
    g.setNode(n.id, { width: FLOW_NODE_WIDTH, height: FLOW_NODE_HEIGHT });
  }
  for (const e of edges) {
    if (g.hasNode(e.from) && g.hasNode(e.to)) {
      g.setEdge(e.from, e.to);
    }
  }
  dagre.layout(g);

  const riskByNode = new Map<string, WhatIfNodeRisk>();
  const impactedNodes = new Set<string>();
  const impactedEdges = new Set<string>();
  if (whatIfSimulation) {
    riskByNode.set(whatIfSimulation.originNodeId, "origin");
    for (const id of whatIfSimulation.impactedNodeIds) {
      impactedNodes.add(id);
    }
    for (const a of whatIfSimulation.affected) {
      riskByNode.set(a.id, a.risk);
    }
    for (const eid of whatIfSimulation.impactedEdgeIds) {
      impactedEdges.add(eid);
    }
  }

  const flowNodes: ContextFlowNodeType[] = nodes.map((n) => {
    const pos = g.node(n.id) as { x: number; y: number } | undefined;
    const isSelected = selection?.kind === "node" && selection.id === n.id;
    const whatIfRisk = riskByNode.get(n.id);
    const isDimmed = whatIfSimulation
      ? impactedNodes.size > 0 && !impactedNodes.has(n.id)
      : selection !== null && connectedNodeIds.size > 0 && !connectedNodeIds.has(n.id);
    return {
      id: n.id,
      type: "contextNode",
      position: {
        x: (pos?.x ?? FLOW_NODE_WIDTH / 2) - FLOW_NODE_WIDTH / 2,
        y: (pos?.y ?? FLOW_NODE_HEIGHT / 2) - FLOW_NODE_HEIGHT / 2,
      },
      data: {
        diagramNode: n,
        selected: isSelected,
        dimmed: isDimmed,
        ...(whatIfRisk ? { whatIfRisk } : {}),
      },
      draggable: false,
      selectable: true,
    };
  });

  const flowEdges: Edge[] = edges.map((e) => {
    const isSelected = selection?.kind === "edge" && selection.id === e.id;
    const isConnected =
      selection?.kind === "node" && (e.from === selection.id || e.to === selection.id);
    const isWhatIfEdge = whatIfSimulation !== null && impactedEdges.has(e.id);
    const targetRisk = riskByNode.get(e.to);
    const isRestricted = e.linkLabel === "restricted";
    const stroke = isWhatIfEdge
      ? targetRisk === "blocked_risk"
        ? "#DE350B"
        : "#FF8B00"
      : isSelected || isConnected
        ? "#0052CC"
        : isRestricted
          ? "#8993A4"
          : "#5E6C84";
    const opacity = whatIfSimulation
      ? isWhatIfEdge
        ? 1
        : 0.25
      : selection && !isSelected && !isConnected
        ? 0.4
        : 1;
    return {
      id: e.id,
      source: e.from,
      target: e.to,
      type: "smoothstep",
      animated: isWhatIfEdge,
      label: shortEdgeLabel(e.linkLabel),
      labelStyle: {
        fontFamily: FONT_SANS,
        fontSize: 9.5,
        fontWeight: 600,
        fill: isWhatIfEdge ? stroke : isSelected || isConnected ? "#0747A6" : "#42526E",
      },
      labelBgStyle: {
        fill: isWhatIfEdge ? "#FFFAE6" : isSelected ? "#DEEBFF" : "#FFFFFF",
        stroke: isWhatIfEdge ? stroke : isSelected || isConnected ? "#4C9AFF" : "#DFE1E6",
        strokeWidth: 1,
      },
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 9,
      style: {
        stroke,
        strokeWidth: isWhatIfEdge || isSelected || isConnected ? 2.2 : 1.5,
        strokeDasharray: isRestricted ? "4 3" : undefined,
        opacity,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: stroke,
        width: 14,
        height: 14,
      },
    };
  });

  return { flowNodes, flowEdges };
}

function BlockDiffViewer({ diffs }: { diffs: BlockDiffView[] }) {
  return (
    <div style={styles.detailField} aria-label="Visual block diff">
      <div style={styles.fieldLabel}>Normative block diff</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {diffs.map((diff, idx) => (
          <div key={`${diff.blockHash}-${idx}`} style={styles.diffCard}>
            <div style={styles.diffMeta}>
              <code style={styles.code}>#{diff.blockHash.slice(0, 8)}</code>
              <span>{diff.mode === "lines" ? "lines" : "words"}</span>
            </div>
            <div style={styles.diffBody}>
              {diff.segments.map((seg, segIdx) => {
                if (seg.status === "added") {
                  return (
                    <span key={segIdx} style={styles.diffAdded}>
                      {seg.value}
                    </span>
                  );
                }
                if (seg.status === "removed") {
                  return (
                    <span key={segIdx} style={styles.diffRemoved}>
                      {seg.value}
                    </span>
                  );
                }
                return <span key={segIdx}>{seg.value}</span>;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CausalTracer(props: CausalTracerProps) {
  const allowGraph = props.allowInlineGraph === true;
  const [viewMode, setViewMode] = useState<"graph" | "workflow">(
    allowGraph ? (props.defaultViewMode ?? "workflow") : "workflow",
  );
  const [selection, setSelection] = useState<SelectionState>(null);
  const [whatIfActive, setWhatIfActive] = useState(false);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<ContextFlowNodeType, Edge> | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !allowGraph || viewMode !== "graph") {
      return;
    }
    setContainerWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => {
      setContainerWidth(el.clientWidth);
      if (rfInstance) {
        try {
          void rfInstance.fitView({ padding: 0.25 });
        } catch {
          // Ignore transient layout measurements
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [rfInstance, viewMode, allowGraph]);

  const profileLabel = resolveProfileLabel(props.role ?? "developer", props.familiarity);
  const nodeById = useMemo(() => new Map(props.nodes.map((n) => [n.id, n])), [props.nodes]);
  const simulatableNodes = useMemo(
    () => props.nodes.filter((n) => !n.restricted),
    [props.nodes],
  );

  const effectiveSelection: SelectionState = useMemo(() => {
    if (selection?.kind === "node" && nodeById.has(selection.id)) {
      return selection;
    }
    if (selection?.kind === "edge" && props.edges.some((e) => e.id === selection.id)) {
      return selection;
    }
    const defaultNode = props.nodes.find((n) => n.kind === "current") ?? props.nodes[0];
    return defaultNode ? { kind: "node", id: defaultNode.id } : null;
  }, [selection, nodeById, props.edges, props.nodes]);

  const whatIfOriginId = useMemo(() => {
    if (!whatIfActive) return null;
    if (
      effectiveSelection?.kind === "node" &&
      !nodeById.get(effectiveSelection.id)?.restricted
    ) {
      return effectiveSelection.id;
    }
    const preferred =
      simulatableNodes.find((n) => n.kind === "spec" || n.kind === "code") ??
      simulatableNodes[0];
    return preferred?.id ?? null;
  }, [whatIfActive, effectiveSelection, nodeById, simulatableNodes]);

  const whatIfSimulation = useMemo(
    () =>
      whatIfActive && whatIfOriginId !== null
        ? simulateWhatIfDownstream(props.nodes, props.edges, whatIfOriginId)
        : null,
    [whatIfActive, whatIfOriginId, props.nodes, props.edges],
  );

  const selectedNode =
    effectiveSelection?.kind === "node" ? (nodeById.get(effectiveSelection.id) ?? null) : null;
  const selectedEdge =
    effectiveSelection?.kind === "edge"
      ? (props.edges.find((e) => e.id === effectiveSelection.id) ?? null)
      : null;

  const connectedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!effectiveSelection) {
      return ids;
    }
    if (effectiveSelection.kind === "node") {
      ids.add(effectiveSelection.id);
      for (const e of props.edges) {
        if (e.from === effectiveSelection.id || e.to === effectiveSelection.id) {
          ids.add(e.from);
          ids.add(e.to);
        }
      }
    } else {
      const edge = props.edges.find((e) => e.id === effectiveSelection.id);
      if (edge) {
        ids.add(edge.from);
        ids.add(edge.to);
      }
    }
    return ids;
  }, [effectiveSelection, props.edges]);

  const { flowNodes, flowEdges } = useMemo(
    () =>
      buildReactFlowGraph(
        props.nodes,
        props.edges,
        effectiveSelection,
        connectedNodeIds,
        whatIfSimulation,
      ),
    [props.nodes, props.edges, effectiveSelection, connectedNodeIds, whatIfSimulation],
  );

  const steps = useMemo(() => props.workflowSteps ?? [], [props.workflowSteps]);

  const handleExport = () => {
    downloadContextDiagramHtml({
      title: props.isSandbox
        ? "Context Intelligence — Sandbox Visual Map"
        : `Context Intelligence — ${props.issueKey || "Context Map"}`,
      issueKey: props.issueKey ?? "context",
      checkedAt: props.checkedAt ?? "",
      lastCheckedAt: props.lastCheckedAt ?? props.checkedAt ?? null,
      profileLabel,
      viewMode,
      nodes: props.nodes,
      edges: props.edges,
      steps,
      suppressedCount: props.suppressed,
      isSandbox: props.isSandbox,
    });
  };

  return (
    <section aria-label="Causal path" style={styles.container}>
      <div style={styles.header}>
        <div>
          <strong style={styles.title}>
            {props.isSandbox
              ? "Context Graph (demo data)"
              : "Context Graph (asUser verified)"}
          </strong>
          <div style={styles.subtitle}>
            Profile: {profileLabel}
            {props.suppressed > 0 ? ` · ${props.suppressed} restricted` : ""}
            {props.blast ? ` · Blast: ${props.blast.activeCount} active, score ${props.blast.totalScore}` : ""}
          </div>
        </div>
        <div style={styles.controls}>
          {allowGraph ? (
            <div role="tablist" aria-label="Diagram view mode" style={styles.segmented}>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "workflow"}
                onClick={() => setViewMode("workflow")}
                style={viewMode === "workflow" ? styles.segActive : styles.segIdle}
              >
                Flujo Guiado
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "graph"}
                onClick={() => setViewMode("graph")}
                style={viewMode === "graph" ? styles.segActive : styles.segIdle}
              >
                Mapa Causal
              </button>
            </div>
          ) : (
            props.onOpenFullscreenGraph && (
              <button
                type="button"
                onClick={props.onOpenFullscreenGraph}
                style={{
                  ...styles.exportBtn,
                  background: "#0052CC",
                  borderColor: "#0052CC",
                  color: "#FFFFFF",
                }}
              >
                Abrir Mapa Causal y Diff (Pantalla Completa)
              </button>
            )
          )}
          {allowGraph && (
            <button
              type="button"
              aria-pressed={whatIfActive}
              onClick={() => {
                const next = !whatIfActive;
                setWhatIfActive(next);
                if (next) {
                  setViewMode("graph");
                  const preferred =
                    simulatableNodes.find((n) => n.kind === "spec" || n.kind === "code") ??
                    simulatableNodes[0];
                  if (preferred && selection?.kind !== "node") {
                    setSelection({ kind: "node", id: preferred.id });
                  }
                }
              }}
              style={{
                ...styles.exportBtn,
                ...(whatIfActive
                  ? {
                      background: "#EAE6FF",
                      borderColor: "#6554C0",
                      color: "#403294",
                    }
                  : {}),
              }}
            >
              Simular cambio
            </button>
          )}
          <button type="button" onClick={handleExport} style={styles.exportBtn}>
            Export visual map
          </button>
        </div>
      </div>

      {allowGraph && viewMode === "graph" && whatIfActive && whatIfSimulation && (
        <div
          aria-label="What-If downstream simulator"
          style={{
            marginBottom: 10,
            padding: "8px 10px",
            borderRadius: 6,
            border: "1px solid #998DD9",
            background: "#F4F5F7",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <strong style={{ fontSize: 12, color: "#403294" }}>Simulador What-If:</strong>
            <select
              aria-label="Nodo origen para simular cambio"
              value={whatIfOriginId ?? ""}
              onChange={(e) => setSelection({ kind: "node", id: e.target.value })}
              style={{
                fontSize: 11,
                padding: "4px 6px",
                borderRadius: 4,
                border: "1px solid #C1C7D0",
                background: "#FFFFFF",
                color: "#172B4D",
              }}
            >
              {simulatableNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  [{NODE_KIND_META[n.kind].label}] {truncateText(n.label, 42)}
                </option>
              ))}
            </select>
            <span style={{ fontSize: 11.5, color: "#172B4D" }}>{whatIfSimulation.summary}</span>
          </div>
          {whatIfSimulation.affected.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {whatIfSimulation.affected.map((item) => {
                const m = WHAT_IF_META[item.risk];
                return (
                  <span
                    key={item.id}
                    style={{
                      fontSize: 10.5,
                      fontWeight: 600,
                      padding: "2px 7px",
                      borderRadius: 999,
                      background: m.bg,
                      color: m.fg,
                      border: `1px solid ${m.border}`,
                    }}
                  >
                    {truncateText(item.label, 28)} · {m.label}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {allowGraph && viewMode === "graph" ? (
        <div style={styles.split}>
          <div style={styles.canvasWrap}>
            <div
              ref={canvasRef}
              style={{
                height: props.isModalFullscreen ? "min(72vh, 640px)" : 380,
                width: "100%",
                minWidth: 0,
                borderRadius: 8,
                border: "1px solid #DFE1E6",
                background: "#FAFBFC",
                overflow: "hidden",
              }}
              aria-label="Interactive causal path diagram"
            >
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={NODE_TYPES}
                onInit={setRfInstance}
                fitView
                fitViewOptions={{ padding: 0.25 }}
                minZoom={0.35}
                maxZoom={1.2}
                nodesDraggable={false}
                nodesConnectable={false}
                proOptions={{ hideAttribution: true }}
                onNodeClick={(_event, node) => setSelection({ kind: "node", id: node.id })}
                onEdgeClick={(_event, edge) => setSelection({ kind: "edge", id: edge.id })}
              >
                <Background color="#DFE1E6" gap={18} size={1} />
                <Controls showInteractive={false} />
                {containerWidth >= 760 && (
                  <MiniMap
                    pannable
                    zoomable
                    style={{ height: 76, width: 120 }}
                    nodeColor={(node) => {
                      const d = (node.data as ContextFlowNodeData | undefined)?.diagramNode;
                      return d ? NODE_KIND_META[d.kind].accent : "#6B778C";
                    }}
                  />
                )}
              </ReactFlow>
            </div>

            <div style={styles.legend} aria-label="Status legend">
              {(Object.keys(NODE_STATUS_META) as DiagramNodeStatus[]).map((status) => (
                <StatusBadge key={status} status={status} />
              ))}
            </div>
          </div>

          <aside style={styles.detailPanel} aria-label="Selected item details">
            {selectedNode && !selectedNode.restricted && (
              <>
                <div style={styles.detailRow}>
                  <span style={styles.kindTag}>{NODE_KIND_META[selectedNode.kind].label}</span>
                  <StatusBadge status={selectedNode.status} />
                </div>
                <strong style={styles.detailTitle}>{selectedNode.label}</strong>
                {(selectedNode.sourceId || selectedNode.blockHash) && (
                  <div style={styles.detailField}>
                    <div style={styles.fieldLabel}>Evidence ID</div>
                    <code style={styles.code}>
                      {selectedNode.blockHash
                        ? `${selectedNode.sourceId ?? selectedNode.id}#${selectedNode.blockHash}`
                        : selectedNode.sourceId}
                    </code>
                  </div>
                )}
                {selectedNode.sectionPath && selectedNode.sectionPath.length > 0 && (
                  <div style={styles.detailField}>
                    <div style={styles.fieldLabel}>Sección ADF</div>
                    <div style={styles.fieldVal}>
                      {selectedNode.sectionPath.join(" / ")}
                      {selectedNode.changeKind ? ` · ${humanChangeLabel(selectedNode.changeKind)}` : ""}
                    </div>
                  </div>
                )}
                {selectedNode.updatedAt && (
                  <div style={styles.detailField}>
                    <div style={styles.fieldLabel}>Timestamp</div>
                    <div style={styles.fieldVal}>{selectedNode.updatedAt}</div>
                  </div>
                )}
                {selectedNode.blockDiffs && selectedNode.blockDiffs.length > 0 && (
                  <BlockDiffViewer diffs={selectedNode.blockDiffs} />
                )}
                {safeHttpsUrl(selectedNode.url) && (
                  <a
                    href={safeHttpsUrl(selectedNode.url)}
                    target="_blank"
                    rel="noreferrer"
                    style={styles.detailLink}
                  >
                    Open source in Jira / Confluence →
                  </a>
                )}
              </>
            )}

            {selectedNode && selectedNode.restricted && (
              <>
                <div style={styles.detailRow}>
                  <span style={styles.kindTag}>Restricted</span>
                  <StatusBadge status="restricted" />
                </div>
                <strong style={styles.detailTitle}>Restricted source</strong>
                <p style={styles.detailNote}>
                  {selectedNode.suppressedCount ?? 1} linked item(s) could not be read under your
                  Atlassian permissions (<code>asUser()</code>). No title, ID, hash, or URL is
                  exposed.
                </p>
              </>
            )}

            {selectedEdge && (
              <>
                <div style={styles.detailRow}>
                  <span style={styles.kindTag}>Relationship</span>
                  <code style={styles.code}>{selectedEdge.linkLabel}</code>
                </div>
                <div style={styles.detailField}>
                  <div style={styles.fieldLabel}>From → To</div>
                  <div style={styles.fieldVal}>
                    {nodeById.get(selectedEdge.from)?.restricted
                      ? "Restricted source"
                      : (nodeById.get(selectedEdge.from)?.label ?? selectedEdge.from)}{" "}
                    →{" "}
                    {nodeById.get(selectedEdge.to)?.restricted
                      ? "Restricted source"
                      : (nodeById.get(selectedEdge.to)?.label ?? selectedEdge.to)}
                  </div>
                </div>
                {selectedEdge.evidenceIds && selectedEdge.evidenceIds.length > 0 && (
                  <div style={styles.detailField}>
                    <div style={styles.fieldLabel}>Verified evidence</div>
                    <code style={styles.code}>{selectedEdge.evidenceIds.join(", ")}</code>
                  </div>
                )}
              </>
            )}

            {!selectedNode && !selectedEdge && (
              <p style={styles.detailNote}>Select any node or connector to inspect details.</p>
            )}
          </aside>
        </div>
      ) : (
        <div style={styles.workflowWrap} aria-label={`Guided workflow for ${profileLabel}`}>
          {steps.length === 0 ? (
            <p style={styles.detailNote}>No workflow steps available for this view.</p>
          ) : (
            <ol style={styles.stepList}>
              {steps.map((step) => (
                <li key={step.stepNumber} style={styles.stepCard}>
                  <div style={styles.stepHead}>
                    <span style={styles.stepNum}>{step.stepNumber}</span>
                    <strong style={styles.stepTitle}>{step.title}</strong>
                    <StatusBadge status={step.status} />
                  </div>
                  <p style={styles.stepDetail}>{step.detail}</p>
                  {step.evidenceIds.length > 0 && (
                    <details style={styles.stepMeta}>
                      <summary style={{ cursor: "pointer" }}>
                        Evidencia técnica ({step.evidenceIds.length})
                      </summary>
                      <div style={{ marginTop: 4 }}>
                        <code style={styles.code}>{step.evidenceIds.join(", ")}</code>
                      </div>
                    </details>
                  )}
                  {step.codePaths && step.codePaths.length > 0 && (
                    <div style={styles.stepMeta}>
                      Código: <code style={styles.code}>{step.codePaths.join(", ")}</code>
                    </div>
                  )}
                  {safeHttpsUrl(step.targetUrl) && (
                    <a
                      href={safeHttpsUrl(step.targetUrl)}
                      target="_blank"
                      rel="noreferrer"
                      style={styles.detailLink}
                    >
                      Open verified source →
                    </a>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}

export function SandboxPanel() {
  const [result, setResult] = useState<ReturnType<typeof runSandboxSimulation> | null>(null);
  const [role, setRole] = useState("tech-lead");
  const [familiarity, setFamiliarity] = useState("working");
  const [changedAt] = useState("2026-12-10T08:00:00.000Z");

  const nodes: DiagramNode[] = useMemo(
    () =>
      SANDBOX_NODES.map((n) => {
        if (n.id === "jira:AUTH-145") {
          return {
            id: n.id,
            label: n.label,
            kind: "current",
            status: result?.drift ? "temporal_drift" : "verified",
            sourceId: "AUTH-145",
            hash: n.hash,
            updatedAt: n.updatedAt,
          };
        }
        if (n.id === "jira:AUTH-142") {
          return {
            id: n.id,
            label: n.label,
            kind: "blocker",
            status: result ? "temporal_drift" : "verified",
            sourceId: "AUTH-142",
            hash: n.hash,
            updatedAt: n.updatedAt,
          };
        }
        if (n.id === "jira:QA-38") {
          return {
            id: n.id,
            label: n.label,
            kind: "downstream",
            status: "verified",
            sourceId: "QA-38",
            hash: n.hash,
            updatedAt: n.updatedAt,
          };
        }
        if (n.kind === "decision") {
          return {
            id: n.id,
            label: n.label,
            kind: "decision",
            status: "verified",
            sourceId: n.id,
            hash: n.hash,
            updatedAt: n.updatedAt,
          };
        }
        return {
          id: n.id,
          label: n.label,
          kind: "spec",
          status: result?.drift ? "temporal_drift" : "verified",
          sourceId: n.id,
          blockHash: n.hash,
          sectionPath: ["Acceptance criteria"],
          changeKind: result ? "requirementChanged" : undefined,
          blockDiffs: result
            ? [
                {
                  blockHash: n.hash,
                  mode: "words",
                  segments: [
                    { status: "unchanged", value: "Access tokens must expire after " },
                    { status: "removed", value: "60 minutes" },
                    { status: "added", value: "15 minutes" },
                    { status: "unchanged", value: " with strict rotation." },
                  ],
                },
              ]
            : undefined,
          updatedAt: n.updatedAt,
        };
      }),
    [result],
  );

  const edges: DiagramEdge[] = useMemo(
    () =>
      SANDBOX_EDGES.map((e, i) => ({
        id: `sandbox-edge-${i}`,
        from: e.from,
        to: e.to,
        linkLabel: e.type,
        evidenceIds: [e.from],
      })),
    [],
  );

  const workflowSteps = useMemo(
    () =>
      buildGuidedWorkflowSteps({
        issueKey: "AUTH-145",
        role,
        familiarity,
        gaps: [
          {
            id: "sandbox-gap-1",
            gapType: "outdatedDocument",
            severity: "high",
            explanation: "Demo spec section changed after work started.",
            ruleId: "requirementChange",
            ruleVersion: "v1",
            detectedAt: changedAt,
            evidence: [
              {
                sourceId: "page:sec-spec",
                kind: "confluencePage",
                title: "Security Spec",
                url: "https://example.invalid/wiki/sec-spec",
                sourceUpdatedAt: changedAt,
                snapshotVersion: "4",
                excerpt: null,
              },
            ],
            blockEvidenceIds: ["page:sec-spec#a1b2c3d4e5f6a7b8"],
            section: {
              sectionId: "sec:demo",
              headingPath: ["Acceptance criteria"],
              changeKind: "requirementChanged",
            },
          },
        ],
        temporalDrift: result?.drift ? [{ documentId: "page:sec-spec" }] : [],
        suppressedCount: 0,
      }),
    [role, familiarity, changedAt, result],
  );

  return (
    <section
      aria-label="Sandbox simulator"
      style={{
        border: "1px dashed #974F0C",
        borderRadius: 8,
        padding: 12,
        marginBottom: 12,
        background: "#FFFAE6",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 8,
        }}
      >
        <div>
          <strong style={{ fontSize: 14, color: "#172B4D" }}>
            Sandbox (demo data — not verified evidence)
          </strong>
          <div style={{ fontSize: 12, color: "#5E6C84" }}>
            Dataset: AUTH-142, AUTH-145, QA-38, ADR-008, Security Spec.
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <select
            aria-label="Sandbox profile"
            value={familiarity === "onboarding" ? "onboarding" : role}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "onboarding") {
                setRole("developer");
                setFamiliarity("onboarding");
              } else {
                setRole(v);
                setFamiliarity("working");
              }
            }}
            style={styles.exportBtn}
          >
            <option value="onboarding">Junior / Onboarding</option>
            <option value="developer">Senior</option>
            <option value="tech-lead">Tech Lead</option>
            <option value="qa">QA</option>
            <option value="pm">PM</option>
          </select>
          <button
            type="button"
            onClick={() => setResult(runSandboxSimulation(changedAt))}
            style={styles.exportBtn}
          >
            Simular cambio en especificación
          </button>
        </div>
      </div>

      <CausalTracer
        nodes={nodes}
        edges={edges}
        workflowSteps={workflowSteps}
        role={role}
        familiarity={familiarity}
        issueKey="AUTH-145"
        checkedAt={changedAt}
        lastCheckedAt={changedAt}
        isSandbox={true}
        suppressed={0}
        allowInlineGraph={true}
        defaultViewMode="graph"
      />

      {result && (
        <p style={{ fontSize: 13, margin: "4px 0 0 0", color: "#172B4D" }}>
          Affected: {result.affected.join(", ") || "none"} · Total blast {result.total}
          {result.drift ? " · Temporal drift detected" : ""}
        </p>
      )}
    </section>
  );
}

export function BriefGroups(props: {
  briefs: BriefView[];
  gapsById: Map<
    string,
    { explanation: string; section?: { headingPath: string[]; changeKind: string }; blockEvidenceIds?: string[] }
  >;
}) {
  const [open, setOpen] = useState(false);
  const grouped = useMemo(() => {
    const g: Record<string, BriefView[]> = {
      CRITICAL: [],
      IMPORTANT: [],
      INFORMATIVE: [],
      ARCHIVED: [],
    };
    for (const b of props.briefs) {
      const arr = g[b.relevance] ?? g.INFORMATIVE!;
      arr.push(b);
    }
    return g;
  }, [props.briefs]);
  const primary = [...(grouped.CRITICAL ?? []), ...(grouped.IMPORTANT ?? [])];
  const secondary = [...(grouped.INFORMATIVE ?? []), ...(grouped.ARCHIVED ?? [])];
  const render = (b: BriefView) => (
    <section
      key={b.id}
      style={{
        border: "1px solid #DFE1E6",
        borderRadius: 8,
        padding: 12,
        marginBottom: 12,
        background: "#fff",
      }}
    >
      <strong style={{ fontSize: 13 }}>
        {b.relevance} · {b.rootSourceId} · {b.count} finding(s)
      </strong>
      {b.items.map((it) => {
        const gap = props.gapsById.get(it.gapId);
        const section = gap?.section;
        const blockIds = gap?.blockEvidenceIds ?? it.evidenceIds.filter((id) => id.includes("#"));
        return (
          <div key={it.gapId} style={{ margin: "6px 0" }}>
            <p style={{ fontSize: 12, margin: 0, fontWeight: 600, color: "#172B4D" }}>
              {humanChangeLabel(section?.changeKind ?? it.ruleId)}{" "}
              <span style={{ fontWeight: 400, color: "#5E6C84" }}>({it.severity})</span>
            </p>
            {section && (
              <p style={{ fontSize: 11, color: "#5E6C84", margin: "2px 0" }}>
                Sección:{" "}
                {section.headingPath.length === 0
                  ? "Cuerpo del documento"
                  : section.headingPath.join(" / ")}
              </p>
            )}
            {(it.evidenceIds.length > 0 || blockIds.length > 0) && (
              <details style={{ fontSize: 11, color: "#5E6C84", marginTop: 2 }}>
                <summary style={{ cursor: "pointer" }}>
                  Ver evidencia técnica ({Math.max(it.evidenceIds.length, blockIds.length)})
                </summary>
                <div style={{ marginTop: 4 }}>
                  <code style={styles.code}>
                    {(blockIds.length > 0 ? blockIds : it.evidenceIds).join(", ")}
                  </code>
                </div>
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
  return (
    <div>
      {primary.map(render)}
      {primary.length === 0 && <p style={{ fontSize: 13 }}>No CRITICAL or IMPORTANT briefs.</p>}
      {secondary.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setOpen(!open)}
            style={{
              fontSize: 13,
              padding: "6px 10px",
              borderRadius: 4,
              border: "1px solid #DFE1E6",
              background: "#F4F5F7",
              cursor: "pointer",
            }}
          >
            {open
              ? "Hide INFORMATIVE / ARCHIVED"
              : `Show INFORMATIVE / ARCHIVED (${secondary.length})`}
          </button>
          {open && secondary.map(render)}
        </>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    border: "1px solid #DFE1E6",
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    background: "#FFFFFF",
  },
  header: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  title: { fontSize: 14, color: "#172B4D" },
  subtitle: { fontSize: 11, color: "#5E6C84", marginTop: 2 },
  controls: { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" },
  segmented: {
    display: "inline-flex",
    border: "1px solid #DFE1E6",
    borderRadius: 6,
    overflow: "hidden",
    background: "#F4F5F7",
  },
  segActive: {
    fontSize: 11,
    fontWeight: 600,
    padding: "5px 9px",
    border: "none",
    background: "#FFFFFF",
    color: "#0052CC",
    cursor: "pointer",
  },
  segIdle: {
    fontSize: 11,
    fontWeight: 500,
    padding: "5px 9px",
    border: "none",
    background: "transparent",
    color: "#42526E",
    cursor: "pointer",
  },
  exportBtn: {
    fontSize: 11,
    fontWeight: 600,
    padding: "5px 9px",
    borderRadius: 6,
    border: "1px solid #DFE1E6",
    background: "#FFFFFF",
    color: "#172B4D",
    cursor: "pointer",
  },
  split: {
    display: "flex",
    flexWrap: "wrap",
    gap: 10,
    alignItems: "stretch",
  },
  canvasWrap: { flex: "1 1 280px", minWidth: 0, width: "100%" },
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  detailPanel: {
    flex: "1 1 210px",
    minWidth: 0,
    maxHeight: 392,
    overflowY: "auto",
    border: "1px solid #EBECF0",
    borderRadius: 6,
    background: "#FAFBFC",
    padding: 10,
    display: "flex",
    flexDirection: "column",
    gap: 6,
    boxSizing: "border-box",
  },
  diffCard: {
    border: "1px solid #DFE1E6",
    borderRadius: 4,
    background: "#FFFFFF",
    padding: "6px 8px",
  },
  diffMeta: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    fontSize: 9.5,
    color: "#6B778C",
    marginBottom: 4,
  },
  diffBody: {
    fontSize: 11,
    lineHeight: 1.5,
    color: "#172B4D",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  diffAdded: {
    background: "#E3FCEF",
    color: "#006644",
    borderRadius: 2,
    padding: "0 2px",
  },
  diffRemoved: {
    background: "#FFEBE6",
    color: "#BF2600",
    textDecoration: "line-through",
    borderRadius: 2,
    padding: "0 2px",
  },
  detailRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    alignItems: "center",
    justifyContent: "space-between",
  },
  kindTag: {
    fontSize: 10,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    color: "#5E6C84",
  },
  detailTitle: { fontSize: 13, color: "#172B4D" },
  detailField: { display: "flex", flexDirection: "column", gap: 2 },
  fieldLabel: { fontSize: 10, fontWeight: 600, color: "#6B778C", textTransform: "uppercase" },
  fieldVal: { fontSize: 11, color: "#172B4D", wordBreak: "break-word" },
  detailNote: { fontSize: 11, color: "#5E6C84", margin: 0, lineHeight: 1.45 },
  detailLink: { fontSize: 11, fontWeight: 600, color: "#0052CC", textDecoration: "none" },
  code: {
    fontFamily: FONT_MONO,
    fontSize: 10.5,
    background: "#EBECF0",
    color: "#172B4D",
    padding: "2px 4px",
    borderRadius: 3,
    wordBreak: "break-all",
  },
  workflowWrap: { paddingTop: 2 },
  stepList: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 },
  stepCard: {
    border: "1px solid #DFE1E6",
    borderRadius: 6,
    padding: 10,
    background: "#FAFBFC",
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  stepHead: { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" },
  stepNum: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 18,
    height: 18,
    borderRadius: 999,
    background: "#0052CC",
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: 700,
  },
  stepTitle: { fontSize: 12.5, color: "#172B4D", flex: 1 },
  stepDetail: { fontSize: 12, color: "#42526E", margin: "2px 0 0 0", lineHeight: 1.45 },
  stepMeta: { fontSize: 11, color: "#5E6C84" },
};

export { LEVELS };

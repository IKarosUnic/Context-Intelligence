/**
 * L8: human-approved remediation plans.
 *
 * Pure: this module builds the exact write payload and refuses anything that
 * was not explicitly approved. The executor in `adapters/remediation.ts` is
 * the only place that sends a write, always `asUser()` and always with one
 * operation key, so a repeated confirmation is a no-op.
 *
 * No trigger and no sweep imports this module.
 */

import { sha256Hex } from "../core/sha256";
import { adfToText } from "../core/adf";
import { diffBlockText, type TextDiffSegment } from "../core/adfDiff";

export type RemediationKind =
  | "createSubtask"
  | "linkSource"
  | "postNote"
  | "syncAcceptanceCriteria"
  | "patchConfluenceSection"
  | "promoteCommentDecision"
  | "batchSyncImpactedIssues";

export interface RemediationInput {
  kind: string;
  issueKey: string;
  /** Stable key for this exact operation: the idempotency unit. */
  operationKey: string;
  /** Must be `true`: a plan is never built for an implicit action. */
  approved: boolean;
  summary?: string;
  description?: string;
  sourceId?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  note?: string;
  role?: string;
}

export interface RemediationPlan {
  kind: RemediationKind;
  issueKey: string;
  operationKey: string;
  /** Human-readable request, shown before the user confirms. */
  preview: string;
  /** Exact request the executor sends. */
  payload: {
    method: "POST";
    path: string;
    body: Record<string, unknown>;
  };
}

export type PlanResult =
  | { ok: true; plan: RemediationPlan }
  | { ok: false; reason: "NOT_APPROVED" | "INVALID_INPUT" | "UNSUPPORTED_KIND" };

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const OPERATION_KEY = /^[A-Za-z0-9:._-]{8,160}$/;

export const MAX_SUMMARY = 200;
export const MAX_DESCRIPTION = 4_000;
export const MAX_NOTE = 5_000;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) {
    return null;
  }
  return trimmed;
}

/**
 * Rovo/MCP models wrap URLs in markdown code fences (`` `url` `` / ```url```)
 * when filling action inputs. Strip those markers and surrounding quotes so
 * the validated URL is the real one; any other junk still fails URL parsing.
 */
function cleanSourceUrl(raw: string): string {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^[`"']+/, "").replace(/[`"',\s]+$/, "");
  return cleaned.trim();
}

/** ADF paragraph document from plain text lines. Never HTML. */
export function adfDocument(textValue: string): Record<string, unknown> {
  const paragraphs = textValue
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => ({
      type: "paragraph",
      content: [{ type: "text", text: line }],
    }));
  return {
    type: "doc",
    version: 1,
    content: paragraphs.length === 0 ? [{ type: "paragraph", content: [] }] : paragraphs,
  };
}

export function projectKeyOf(issueKey: string): string {
  return issueKey.slice(0, issueKey.lastIndexOf("-"));
}

/** Deterministic idempotency key for one remediation of one issue. */
export function operationKeyFor(kind: RemediationKind, issueKey: string, parts: string[]): string {
  const digest = sha256Hex([kind, issueKey, ...parts].join("|")).slice(0, 16);
  return `rm:${kind}:${issueKey}:${digest}`;
}

export function planRemediation(input: RemediationInput): PlanResult {
  if (input.approved !== true) {
    return { ok: false, reason: "NOT_APPROVED" };
  }
  const issueKey = typeof input.issueKey === "string" ? input.issueKey.trim().toUpperCase() : "";
  if (!ISSUE_KEY.test(issueKey)) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  if (typeof input.operationKey !== "string" || !OPERATION_KEY.test(input.operationKey)) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  const base = { issueKey, operationKey: input.operationKey };

  if (input.kind === "createSubtask") {
    const summary = text(input.summary, MAX_SUMMARY);
    const description = text(input.description, MAX_DESCRIPTION);
    if (summary === null || description === null) {
      return { ok: false, reason: "INVALID_INPUT" };
    }
    return {
      ok: true,
      plan: {
        kind: "createSubtask",
        ...base,
        preview: `Create a subtask under ${issueKey}\nSummary: ${summary}\nDescription: ${description}`,
        payload: {
          method: "POST",
          path: "/rest/api/3/issue",
          body: {
            fields: {
              project: { key: projectKeyOf(issueKey) },
              parent: { key: issueKey },
              summary,
              description: adfDocument(description),
            },
          },
        },
      },
    };
  }

  if (input.kind === "linkSource") {
    const sourceId = typeof input.sourceId === "string" ? input.sourceId.trim() : "";
    const sourceUrl = typeof input.sourceUrl === "string" ? cleanSourceUrl(input.sourceUrl) : "";
    const sourceTitle = text(input.sourceTitle, MAX_SUMMARY);
    const isPage = /^page:\d+$/.test(sourceId);
    const isIssue = /^jira:[A-Z][A-Z0-9_]+-\d+$/.test(sourceId);
    let url: URL | null = null;
    try {
      url = new URL(sourceUrl);
    } catch {
      url = null;
    }
    if (
      (!isPage && !isIssue) ||
      sourceTitle === null ||
      url === null ||
      url.protocol !== "https:" ||
      sourceUrl.length > 2_000
    ) {
      return { ok: false, reason: "INVALID_INPUT" };
    }
    return {
      ok: true,
      plan: {
        kind: "linkSource",
        ...base,
        preview: `Link ${sourceId} to ${issueKey}\nTitle: ${sourceTitle}\nURL: ${sourceUrl}`,
        payload: {
          method: "POST",
          path: `/rest/api/3/issue/${issueKey}/remotelink`,
          body: {
            globalId: input.operationKey,
            object: { url: sourceUrl, title: sourceTitle },
          },
        },
      },
    };
  }

  if (input.kind === "postNote") {
    const note = text(input.note, MAX_NOTE);
    if (note === null) {
      return { ok: false, reason: "INVALID_INPUT" };
    }
    return {
      ok: true,
      plan: {
        kind: "postNote",
        ...base,
        preview: `Post a context impact note on ${issueKey}\n${note}`,
        payload: {
          method: "POST",
          path: `/rest/api/3/issue/${issueKey}/comment`,
          body: { body: adfDocument(note) },
        },
      },
    };
  }

  return { ok: false, reason: "UNSUPPORTED_KIND" };
}

/** P1: one changed section, as the verifier saw it. */
export interface GuidedSection {
  headingPath: string[];
  changeKind: string;
  evidenceIds: string[];
}

export interface GuidedGap {
  explanation: string;
  ruleId: string;
  evidenceIds: string[];
  headingPath?: string[];
  changeKind?: string;
}

function sectionLabel(path: readonly string[]): string {
  return path.length === 0 ? "document body" : path.join(" / ");
}

function sectionsOf(gaps: readonly GuidedGap[]): GuidedSection[] {
  const out: GuidedSection[] = [];
  for (const gap of gaps) {
    if (gap.headingPath === undefined || gap.changeKind === undefined) {
      continue;
    }
    if (gap.changeKind === "cosmetic") {
      continue;
    }
    out.push({
      headingPath: [...gap.headingPath],
      changeKind: gap.changeKind,
      evidenceIds: gap.evidenceIds.filter((id) => id.includes("#")),
    });
  }
  return out;
}

/**
 * P1: a subtask draft from verified findings, adapted to the role.
 * - Junior / Dev: an implementation checklist with the blocks to read first.
 * - QA: test criteria derived from each changed section.
 * - Tech Lead / PM: coordination steps with a named owner per change.
 * Every line cites an evidence id that the caller verified.
 */
export function guidedSubtaskDraft(input: {
  issueKey: string;
  role: string;
  gaps: readonly GuidedGap[];
}): { summary: string; description: string } {
  const issueKey = input.issueKey.trim().toUpperCase();
  const role = input.role === "qa" || input.role === "tech-lead" || input.role === "pm" ? input.role : "developer";
  const sections = sectionsOf(input.gaps);
  const evidence = [...new Set(input.gaps.flatMap((gap) => gap.evidenceIds))].slice(0, 10);
  const lines: string[] = [];

  if (role === "qa") {
    lines.push(`Verify the current requirement for ${issueKey}.`);
    for (const section of sections) {
      lines.push(`Test: ${sectionLabel(section.headingPath)} (${section.changeKind}).`);
      lines.push(`Evidence: ${section.evidenceIds.slice(0, 3).join(", ") || "none recorded"}.`);
      lines.push("Check the old behaviour still passes, then check the new wording.");
    }
    if (sections.length === 0) {
      lines.push("No section change is visible. Confirm the linked page before you test.");
    }
  } else if (role === "tech-lead" || role === "pm") {
    lines.push(`Coordinate the change in ${issueKey}.`);
    for (const section of sections) {
      lines.push(`Assign an owner for ${sectionLabel(section.headingPath)} (${section.changeKind}).`);
    }
    lines.push("Confirm Dev and QA reviewed the cited blocks before work continues.");
  } else {
    lines.push(`Implement the current requirement for ${issueKey}.`);
    if (sections.length > 0) {
      lines.push("Read first:");
      for (const section of sections.slice(0, 5)) {
        lines.push(`- ${sectionLabel(section.headingPath)} (${section.changeKind}): ${section.evidenceIds.slice(0, 2).join(", ") || "no block id"}`);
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
      : role === "tech-lead" || role === "pm"
        ? `Coordinate requirement change: ${issueKey}`
        : `Implement requirement change: ${issueKey}`;
  return { summary: summary.slice(0, MAX_SUMMARY), description: lines.join("\n").slice(0, MAX_DESCRIPTION) };
}

/** P1: one comment with the verified findings, never a hidden title. */
export function contextBriefNote(input: {
  issueKey: string;
  checkedAt: string;
  gaps: readonly GuidedGap[];
}): string {
  const lines = [`Context brief for ${input.issueKey.trim().toUpperCase()} (checked ${input.checkedAt}).`];
  const gaps = input.gaps.slice(0, 10);
  if (gaps.length === 0) {
    lines.push("No confirmed finding was visible to this user.");
  }
  for (const gap of gaps) {
    const where = gap.headingPath === undefined ? "" : ` [${sectionLabel(gap.headingPath)}]`;
    lines.push(`- ${gap.ruleId}${where}: ${gap.explanation}`);
    lines.push(`  Evidence: ${gap.evidenceIds.slice(0, 5).join(", ") || "none recorded"}.`);
  }
  lines.push("Readiness was not changed by this note.");
  return lines.join("\n").slice(0, MAX_NOTE);
}

/** Evidence line for a note: ids are cited verbatim, never invented. */
export function evidenceLine(evidenceIds: readonly string[]): string {
  const clean = evidenceIds.filter((id) => id.length > 0 && id.length <= 200).slice(0, 10);
  return clean.length === 0 ? "Evidence: none recorded." : `Evidence: ${clean.join(", ")}.`;
}

export interface MergedAcceptanceCriteria {
  beforeText: string;
  afterText: string;
  updatedAdf: Record<string, unknown>;
}

/**
 * Merge an updated `Acceptance Criteria` heading section into an existing Jira
 * ADF description, preserving all other top-level nodes verbatim.
 */
export function mergeAcceptanceCriteriaAdf(
  existingDescription: unknown,
  criteriaLines: readonly string[],
  evidenceIds: readonly string[],
): MergedAcceptanceCriteria {
  const isDoc =
    existingDescription !== null &&
    typeof existingDescription === "object" &&
    (existingDescription as { type?: unknown }).type === "doc" &&
    Array.isArray((existingDescription as { content?: unknown }).content);

  const existingContent: Array<Record<string, unknown>> = isDoc
    ? ((existingDescription as { content: unknown[] }).content.filter(
        (node): node is Record<string, unknown> => node !== null && typeof node === "object",
      ) as Array<Record<string, unknown>>)
    : typeof existingDescription === "string" && existingDescription.trim().length > 0
      ? [
          {
            type: "paragraph",
            content: [{ type: "text", text: existingDescription.trim() }],
          },
        ]
      : [];

  const beforeText = isDoc
    ? adfToText(existingDescription)
    : typeof existingDescription === "string"
      ? existingDescription.trim()
      : "";

  const headingIdx = existingContent.findIndex((node) => {
    if (node["type"] !== "heading") return false;
    return /^acceptance criteria\b/i.test(adfToText(node).trim());
  });

  const cleanCriteria = criteriaLines.map((l) => l.trim()).filter((l) => l.length > 0).slice(0, 30);
  const newSection: Array<Record<string, unknown>> = [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "Acceptance Criteria" }],
    },
    {
      type: "bulletList",
      content: cleanCriteria.map((line) => ({
        type: "listItem",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: line }],
          },
        ],
      })),
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: evidenceLine(evidenceIds),
        },
      ],
    },
  ];

  let mergedContent: Array<Record<string, unknown>>;
  if (headingIdx >= 0) {
    const startNode = existingContent[headingIdx]!;
    const startAttrs =
      startNode["attrs"] !== null && typeof startNode["attrs"] === "object"
        ? (startNode["attrs"] as { level?: unknown })
        : {};
    const startLevel = typeof startAttrs.level === "number" ? startAttrs.level : 2;
    let endIdx = existingContent.length;
    for (let i = headingIdx + 1; i < existingContent.length; i += 1) {
      const node = existingContent[i]!;
      if (node["type"] === "heading") {
        const attrs =
          node["attrs"] !== null && typeof node["attrs"] === "object"
            ? (node["attrs"] as { level?: unknown })
            : {};
        const level = typeof attrs.level === "number" ? attrs.level : 1;
        if (level <= startLevel) {
          endIdx = i;
          break;
        }
      }
    }
    mergedContent = [
      ...existingContent.slice(0, headingIdx),
      ...newSection,
      ...existingContent.slice(endIdx),
    ];
  } else {
    mergedContent = [...existingContent, ...newSection];
  }

  const updatedAdf: Record<string, unknown> = {
    type: "doc",
    version: 1,
    content: mergedContent,
  };
  const afterText = adfToText(updatedAdf);
  return { beforeText, afterText, updatedAdf };
}

export interface AcceptanceCriteriaSyncInput {
  issueKey: string;
  operationKey: string;
  approved: boolean;
  existingDescription: unknown;
  criteria: readonly string[];
  evidenceIds: readonly string[];
}

export interface AcceptanceCriteriaSyncPlan {
  kind: "syncAcceptanceCriteria";
  issueKey: string;
  operationKey: string;
  beforeText: string;
  afterText: string;
  diffMode: "words" | "lines";
  diffSegments: TextDiffSegment[];
  preview: string;
  payload: {
    method: "PUT";
    path: string;
    body: { fields: { description: Record<string, unknown> } };
  };
}

export type AcceptanceCriteriaPlanResult =
  | { ok: true; plan: AcceptanceCriteriaSyncPlan }
  | { ok: false; reason: "NOT_APPROVED" | "INVALID_INPUT" };

export function planAcceptanceCriteriaSync(
  input: AcceptanceCriteriaSyncInput,
): AcceptanceCriteriaPlanResult {
  if (input.approved !== true) {
    return { ok: false, reason: "NOT_APPROVED" };
  }
  const issueKey = typeof input.issueKey === "string" ? input.issueKey.trim().toUpperCase() : "";
  if (!ISSUE_KEY.test(issueKey)) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  if (typeof input.operationKey !== "string" || !OPERATION_KEY.test(input.operationKey)) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  const cleanCriteria = input.criteria.map((c) => c.trim()).filter((c) => c.length > 0);
  if (cleanCriteria.length === 0) {
    return { ok: false, reason: "INVALID_INPUT" };
  }
  const merged = mergeAcceptanceCriteriaAdf(
    input.existingDescription,
    cleanCriteria,
    input.evidenceIds,
  );
  const diff = diffBlockText(merged.beforeText, merged.afterText);
  const previewLines = [
    `Sync Acceptance Criteria on ${issueKey}`,
    `Evidence: ${input.evidenceIds.join(", ") || "none recorded"}`,
    "--- Before ---",
    merged.beforeText || "(empty)",
    "--- After ---",
    merged.afterText,
  ];
  return {
    ok: true,
    plan: {
      kind: "syncAcceptanceCriteria",
      issueKey,
      operationKey: input.operationKey,
      beforeText: merged.beforeText,
      afterText: merged.afterText,
      diffMode: diff.mode,
      diffSegments: diff.segments,
      preview: previewLines.join("\n").slice(0, MAX_NOTE),
      payload: {
        method: "PUT",
        path: `/rest/api/3/issue/${issueKey}`,
        body: {
          fields: {
            description: merged.updatedAdf,
          },
        },
      },
    },
  };
}

export interface PageChangeGapLike {
  ruleId: string;
  explanation: string;
  evidenceIds: readonly string[];
  headingPath?: readonly string[];
  changeKind?: string;
}

/**
 * Derive Acceptance Criteria lines and verified evidence ids for one issue
 * from its `requirementChange` gaps referencing `pageSourceId`.
 */
export function criteriaForPageChange(
  gaps: readonly PageChangeGapLike[],
  pageSourceId: string,
): { criteria: string[]; evidenceIds: string[] } {
  const normPage = pageSourceId.trim();
  const blockPrefix = `${normPage}#`;
  const criteria: string[] = [];
  const evidenceSet = new Set<string>();

  for (const gap of gaps) {
    const isReqChange =
      gap.ruleId === "requirementChange" || gap.changeKind === "requirementChanged";
    if (!isReqChange) {
      continue;
    }
    const matching = gap.evidenceIds.filter(
      (id) => id === normPage || id.startsWith(blockPrefix),
    );
    if (matching.length === 0) {
      continue;
    }
    const prefix =
      gap.headingPath && gap.headingPath.length > 0
        ? `[${gap.headingPath.join(" / ")}] `
        : "";
    const line = `${prefix}${gap.explanation}`.replace(/[ \t\r\n]+/g, " ").trim().slice(0, 300);
    if (line.length > 0 && !criteria.includes(line) && criteria.length < 10) {
      criteria.push(line);
    }
    for (const ev of matching) {
      if (evidenceSet.size < 10) {
        evidenceSet.add(ev);
      }
    }
  }

  return { criteria, evidenceIds: [...evidenceSet] };
}

export function batchOperationKey(
  sourceId: string,
  issueKey: string,
  criteria: readonly string[],
): string {
  return operationKeyFor("syncAcceptanceCriteria", issueKey.trim().toUpperCase(), [
    sourceId.trim(),
    ...criteria,
  ]);
}

export interface BatchSyncItemInput {
  issueKey: string;
  existingDescription: unknown;
  criteria: readonly string[];
  evidenceIds: readonly string[];
}

export interface BatchSyncItemPlan {
  issueKey: string;
  ok: boolean;
  reason?: string;
  plan?: AcceptanceCriteriaSyncPlan;
}

export function planBatchAcceptanceCriteriaSync(input: {
  sourceId: string;
  items: readonly BatchSyncItemInput[];
}): BatchSyncItemPlan[] {
  const sourceId = input.sourceId.trim();
  const results: BatchSyncItemPlan[] = [];
  for (const item of input.items) {
    const issueKey = item.issueKey.trim().toUpperCase();
    const cleanCriteria = item.criteria.map((c) => c.trim()).filter((c) => c.length > 0);
    if (cleanCriteria.length === 0) {
      results.push({ issueKey, ok: false, reason: "NO_VERIFIED_CHANGE" });
      continue;
    }
    const operationKey = batchOperationKey(sourceId, issueKey, cleanCriteria);
    const planned = planAcceptanceCriteriaSync({
      issueKey,
      operationKey,
      approved: true,
      existingDescription: item.existingDescription,
      criteria: cleanCriteria,
      evidenceIds: item.evidenceIds,
    });
    if (!planned.ok) {
      results.push({ issueKey, ok: false, reason: planned.reason });
    } else {
      results.push({ issueKey, ok: true, plan: planned.plan });
    }
  }
  return results;
}

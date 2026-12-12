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

export type RemediationKind = "createSubtask" | "linkSource" | "postNote";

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
    const sourceUrl = typeof input.sourceUrl === "string" ? input.sourceUrl.trim() : "";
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

/** Evidence line for a note: ids are cited verbatim, never invented. */
export function evidenceLine(evidenceIds: readonly string[]): string {
  const clean = evidenceIds.filter((id) => id.length > 0 && id.length <= 200).slice(0, 10);
  return clean.length === 0 ? "Evidence: none recorded." : `Evidence: ${clean.join(", ")}.`;
}

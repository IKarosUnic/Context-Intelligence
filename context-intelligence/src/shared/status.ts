/**
 * Task 1 status contract (deterministic core).
 *
 * This module is the single source of truth for the "app installed and
 * operational" response. It has no Forge, React, or LLM dependency, so it can
 * be unit tested anywhere and reused unchanged by later tasks.
 *
 * Architectural constraints honoured here (Phase 0):
 * - Deterministic core independent of LLM availability: status is computed
 *   from fixed inputs only. No model call can change it.
 * - Permission-aware: the resolver reports the identity mode used (asUser)
 *   so the UI never implies app-level access it does not have.
 * - Evidence-based: every field is either a literal fact or derived from a
 *   validated input. No finding is invented.
 */

export const APP_NAME = "Context Intelligence";
export const APP_PHASE = "Task 1 — Forge foundation";

/** Modes the Forge resolver can legitimately report. */
export type IdentityMode = "asUser" | "asApp" | "unknown";

/** Surfaces served by this app in Task 1. */
export type Surface = "issuePanel" | "globalPage";

export interface HealthRequest {
  /** Logical surface that invoked the resolver. */
  surface: Surface;
  /** Issue key from Forge extension context, when present (panel only). */
  issueKey?: string;
  /** Identity mode the backend actually used for this call. */
  identityMode: IdentityMode;
  /** ISO timestamp supplied by the caller (kept injectable for tests). */
  nowIso: string;
}

export interface HealthResponse {
  app: string;
  phase: string;
  status: "operational";
  surface: Surface;
  issueKey: string | null;
  identityMode: IdentityMode;
  jiraReadable: boolean | null;
  checkedAt: string;
  message: string;
}

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;

/**
 * Validate and normalise an issue key coming from extension context.
 * Returns null for anything that is not a plausible Jira issue key.
 * This is input hygiene only; it is NOT an authorisation check.
 */
export function sanitizeIssueKey(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim().toUpperCase();
  return ISSUE_KEY_PATTERN.test(trimmed) ? trimmed : null;
}

/** Narrow an unknown value to a known IdentityMode. Defaults to "unknown". */
export function sanitizeIdentityMode(value: unknown): IdentityMode {
  return value === "asUser" || value === "asApp" ? value : "unknown";
}

/** Narrow an unknown value to a known Surface. Defaults to "issuePanel". */
export function sanitizeSurface(value: unknown): Surface {
  return value === "globalPage" ? "globalPage" : "issuePanel";
}

/**
 * Build the health response.
 *
 * `jiraReadable` is tri-state on purpose:
 * - true  — the backend confirmed the current user can read the issue.
 * - false — the backend confirmed the user cannot read the issue.
 * - null  — not checked (global page, or no issue key).
 * The UI must render null as "not checked", never as success.
 */
export function buildHealthResponse(
  request: HealthRequest,
  jiraReadable: boolean | null,
): HealthResponse {
  const issueKey = sanitizeIssueKey(request.issueKey);
  const surface = sanitizeSurface(request.surface);
  const identityMode = sanitizeIdentityMode(request.identityMode);
  const checkedAt =
    typeof request.nowIso === "string" && request.nowIso.length > 0
      ? request.nowIso
      : new Date().toISOString();

  const where = surface === "globalPage" ? "global page" : "issue panel";
  const issueText = issueKey ? ` Issue: ${issueKey}.` : "";

  return {
    app: APP_NAME,
    phase: APP_PHASE,
    status: "operational",
    surface,
    issueKey,
    identityMode,
    jiraReadable,
    checkedAt,
    message:
      `Context Intelligence is installed and responding on the ${where}.` +
      issueText +
      " Task 1 scope: foundation and health check only. No context analysis yet.",
  };
}

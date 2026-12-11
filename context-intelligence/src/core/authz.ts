/**
 * Authorization and disclosure policy (step 2.6 fix for the 403/404 review).
 *
 * One place decides what a read failure *means*, and one place decides what the
 * caller may see. Two rules keep the layers apart:
 * - An upstream Atlassian status is classified here, never re-labelled by a rule.
 * - Our own refusal (a bad request, a missing tenant) is a separate code.
 *
 * Disclosure policy:
 * - 403 (forbidden): the user is authenticated but not allowed. The panel may say
 *   that a source is not available. It must not show title, id, url, version,
 *   body, or the fact that a relationship exists.
 * - 404 (not found): the resource does not exist. The panel may say a link is
 *   broken. It must not invent a resource.
 * - 5xx / network: unavailable. Nothing about the resource is known.
 * A 404 is never turned into a 403, and a 403 is never turned into a 404.
 */

/** Result of one read against Jira or Confluence. */
export type ReadOutcome = "ok" | "forbidden" | "notFound" | "unavailable";

/** Our own refusal or fault, distinct from an upstream status. */
export type ReasonCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "UPSTREAM_UNAVAILABLE"
  | "NO_CONTEXT"
  | "INVALID_INPUT"
  | "TENANT_MISMATCH"
  | "STORAGE_UNAVAILABLE"
  | "INTERNAL";

export type Subject = "issue" | "page";

export interface ReadDenial {
  outcome: Exclude<ReadOutcome, "ok">;
  code: ReasonCode;
  /** HTTP equivalent, so a future HTTP surface cannot pick something else. */
  httpStatus: 403 | 404 | 503;
  /** User-facing sentence. Contains no title, id, url or version. */
  message: string;
  /** True only when naming the resource reveals nothing new (404, or own 403). */
  revealsExistence: boolean;
}

/** Map an upstream status to an outcome. 0 means the request did not complete. */
export function classifyStatus(status: number): ReadOutcome {
  if (status >= 200 && status < 300) {
    return "ok";
  }
  if (status === 401 || status === 403) {
    return "forbidden";
  }
  if (status === 404 || status === 410) {
    return "notFound";
  }
  return "unavailable";
}

const DENIALS: Record<Exclude<ReadOutcome, "ok">, ReadDenial> = {
  forbidden: {
    outcome: "forbidden",
    code: "FORBIDDEN",
    httpStatus: 403,
    message: "A source for this context is not available to you.",
    revealsExistence: false,
  },
  notFound: {
    outcome: "notFound",
    code: "NOT_FOUND",
    httpStatus: 404,
    message: "A linked source was not found.",
    revealsExistence: true,
  },
  unavailable: {
    outcome: "unavailable",
    code: "UPSTREAM_UNAVAILABLE",
    httpStatus: 503,
    message: "Atlassian did not answer. Try again later.",
    revealsExistence: false,
  },
};

/**
 * Message for a failed read of a subject. The subject only selects wording; it
 * never adds an id or a title.
 */
export function denialFor(outcome: Exclude<ReadOutcome, "ok">, subject: Subject): ReadDenial {
  const base = DENIALS[outcome];
  if (subject === "issue") {
    if (outcome === "forbidden") {
      return {
        ...base,
        message: "You do not have permission to view this issue.",
        // The user asked for a specific issue, so its existence is not a secret.
        revealsExistence: true,
      };
    }
    if (outcome === "notFound") {
      return { ...base, message: "This issue was not found." };
    }
    return { ...base, message: "Jira did not answer. Try again later." };
  }
  if (outcome === "forbidden") {
    return { ...base, message: "A linked page is not available to you." };
  }
  if (outcome === "notFound") {
    return { ...base, message: "A linked page no longer exists." };
  }
  return { ...base, message: "Confluence did not answer. Try again later." };
}

/** Only a successful read may be used as evidence or shown as a link. */
export function isEvidenceVisible(outcome: ReadOutcome): boolean {
  return outcome === "ok";
}

/**
 * Whether a gap may cite a source that this request could not read.
 * Never: unverified evidence is suppressed, not softened.
 */
export function mayCiteUnreadSource(_outcome: ReadOutcome): boolean {
  return false;
}

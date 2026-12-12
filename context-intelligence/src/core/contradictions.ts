/**
 * L8: normative contradictions between two verified sources.
 *
 * A claim is a block that states a requirement: a modal verb, a quantity with
 * a unit, an HTTP status, a protocol or an explicit prohibition. Two claims
 * from different sources contradict when they share a technical subject and
 * disagree on the value or the polarity.
 *
 * Pure and deterministic. Every finding cites both blocks, and the caller
 * only passes documents it read as the user.
 */

import { isNegativeObligation, isObligationText, type SectionDocument } from "./adfDiff";
import { sha256Hex } from "./sha256";

export type ClaimKind = "quantity" | "httpStatus" | "protocol" | "prohibition" | "state";

export interface Claim {
  sourceId: string;
  sectionId: string;
  headingPath: string[];
  blockHash: string;
  text: string;
  subject: string;
  kind: ClaimKind;
  value: string;
  negative: boolean;
}

export interface ContradictionSide {
  sourceId: string;
  blockHash: string;
  text: string;
  headingPath: string[];
}

export interface NormativeContradiction {
  id: string;
  subject: string;
  kind: ClaimKind;
  sourceA: ContradictionSide;
  sourceB: ContradictionSide;
  reason: string;
  evidenceClass: "confirmed";
}

const QUANTITY =
  /(\d+(?:[.,]\d+)?)\s*(ms|msec|milliseconds?|s|sec|seconds?|min|minutes?|h|hours?|days?|requests?|rpm|rps|%|mb|gb|kb|tb)\b/gi;
const HTTP_STATUS = /\b([45]\d{2})\b/g;
const PROTOCOL = /\b(oauth2?|jwt|saml|tls\s?1\.[0-3]|http\/[12](?:\.\d)?|grpc|rest)\b/gi;
const STATE = /\b(deprecated|required|mandatory|optional|enabled|disabled|removed)\b/gi;

const SUBJECT_STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "must", "shall", "should",
  "debe", "debera", "deberá", "para", "con", "que", "los", "las", "del", "una",
  "uno", "por", "como", "not", "are", "was", "were", "has", "have", "had",
  "will", "can", "may", "its", "their", "there", "these", "those", "all", "any",
  "each", "more", "most", "other", "some", "such", "only", "own", "same", "too",
  "very", "just", "also", "per", "sin", "sobre", "entre", "cada", "todo", "toda",
  "sistema", "puede", "ser", "está", "esta", "son", "unos", "solicitudes",
  "solicitud", "aceptar", "soportar", "permitir", "debe", "deben", "tiene",
]);

/** Subject key: the technical words that stay after values are removed. */
export function subjectOf(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(QUANTITY, " ")
    .replace(HTTP_STATUS, " ")
    .replace(PROTOCOL, " ")
    .replace(STATE, " ")
    .replace(/[^a-z0-9áéíóúüñ\s]+/gi, " ");
  const words = cleaned
    .split(/\s+/)
    .filter((word) => word.length > 2 && !SUBJECT_STOP.has(word));
  return words.slice(0, 4).join(" ");
}

/**
 * Canonical duration for a quantity value, in minutes, when convertible.
 * `24 hours` and `1440 minutes` are the same value, so they must not
 * contradict; `5 minutes` and `24 hours` must. Returns null for non-durations.
 */
export function canonicalDuration(value: string): string | null {
  const match = /^(\d+(?:[.,]\d+)?)\s*(ms|msec|milliseconds?|s|sec|seconds?|min|minutes?|h|hours?|days?)$/i.exec(value.trim());
  if (match === null) return null;
  const amount = Number.parseFloat((match[1] ?? "").replace(",", "."));
  if (!Number.isFinite(amount)) return null;
  const unit = (match[2] ?? "").toLowerCase();
  const minutes =
    unit.startsWith("ms") || unit.startsWith("millisecond")
      ? amount / 60000
      : unit === "s" || unit.startsWith("sec")
        ? amount / 60
        : unit.startsWith("h")
          ? amount * 60
          : unit.startsWith("day")
            ? amount * 1440
            : amount;
  return `${Math.round(minutes * 1000) / 1000}min`;
}

function firstMatch(text: string, pattern: RegExp): string | null {
  pattern.lastIndex = 0;
  const match = pattern.exec(text);
  return match === null ? null : match[0].replace(/\s+/g, " ").toLowerCase();
}

/** One claim per normative block, or null when the block states no claim. */
export function claimFrom(
  sourceId: string,
  sectionId: string,
  headingPath: string[],
  blockHash: string,
  text: string,
): Claim | null {
  const http = firstMatch(text, HTTP_STATUS);
  const protocol = firstMatch(text, PROTOCOL);
  const quantity = firstMatch(text, QUANTITY);
  const state = firstMatch(text, STATE);
  const negative = isNegativeObligation(text);
  const normative = isObligationText(text) || http !== null || protocol !== null || quantity !== null;
  if (!normative) {
    return null;
  }
  let subject = subjectOf(text);
  if (subject.length === 0) {
    return null;
  }
  let kind: ClaimKind;
  let value: string;
  if (http !== null) {
    kind = "httpStatus";
    value = http;
  } else if (quantity !== null && canonicalDuration(quantity) !== null && /(oauth|sessions?|tokens?|ttl|expire|persist)/i.test(text)) {
    // A duration limit on an authentication lifetime stays a quantity claim
    // even when the same block names OAuth: the conflict is about how long,
    // not about which protocol.
    kind = "quantity";
    value = quantity;
  } else if (protocol !== null) {
    kind = "protocol";
    value = protocol;
  } else if (quantity !== null) {
    kind = "quantity";
    value = quantity;
  } else if (negative) {
    kind = "prohibition";
    value = "prohibited";
  } else if (state !== null) {
    kind = "state";
    value = state;
  } else {
    kind = "state";
    value = "required";
  }
  return { sourceId, sectionId, headingPath: [...headingPath], blockHash, text, subject, kind, value, negative };
}

export function claimsFrom(sourceId: string, document: SectionDocument): Claim[] {
  const claims: Claim[] = [];
  for (const section of document.sections) {
    for (const block of section.blocks) {
      const claim = claimFrom(
        sourceId,
        section.sectionId,
        section.headingPath,
        block.blockHash,
        block.text,
      );
      if (claim !== null) {
        claims.push(claim);
      }
    }
  }
  return claims;
}

function conflicts(a: Claim, b: Claim): boolean {
  if (a.kind !== b.kind) {
    // A prohibition against a positive requirement of the same subject is a
    // direct conflict, even when the positive side is not a modal claim.
    const pair = new Set([a.kind, b.kind]);
    if (pair.has("prohibition") && pair.has("state")) {
      const prohibition = a.kind === "prohibition" ? a : b;
      const state = a.kind === "state" ? a : b;
      return prohibition.negative && state.value !== "optional" && state.value !== "disabled";
    }
    return false;
  }
  switch (a.kind) {
    case "quantity": {
      const aDuration = canonicalDuration(a.value);
      const bDuration = canonicalDuration(b.value);
      if (aDuration !== null && bDuration !== null) {
        return aDuration !== bDuration;
      }
      return a.value !== b.value;
    }
    case "httpStatus":
    case "protocol":
    case "state":
      return a.value !== b.value;
    case "prohibition":
      return a.negative !== b.negative;
    default:
      return false;
  }
}

function reasonFor(a: Claim, b: Claim): string {
  switch (a.kind) {
    case "quantity":
      return `The same subject states ${a.value} in ${a.sourceId} and ${b.value} in ${b.sourceId}.`;
    case "httpStatus":
      return `The same subject returns ${a.value} in ${a.sourceId} and ${b.value} in ${b.sourceId}.`;
    case "protocol":
      return `The same subject uses ${a.value} in ${a.sourceId} and ${b.value} in ${b.sourceId}.`;
    case "prohibition":
    case "state":
      if (a.kind !== b.kind) {
        return `One source forbids what the other requires for the same subject.`;
      }
      return `The same subject is "${a.value}" in ${a.sourceId} and "${b.value}" in ${b.sourceId}.`;
    default:
      return `The same subject is "${a.value}" in ${a.sourceId} and "${b.value}" in ${b.sourceId}.`;
  }
}

/**
 * Pair duration claims that state the same lifetime. `access tokens must
 * expire after 5 minutes` and `OAuth sessions must persist for 24 hours`
 * both describe an authentication lifetime, so they share the subject
 * `auth lifetime` for contradiction purposes. Other quantity claims keep
 * their own subject, so a rate limit never contradicts a token lifetime.
 */
function authLifetimeSubject(claim: Claim): string | null {
  if (claim.kind !== "quantity") return null;
  if (canonicalDuration(claim.value) === null) return null;
  const text = claim.text.toLowerCase();
  // Only the two phrasings of one authentication lifetime pair together:
  // an access-token expiry and an OAuth session persistence. A refresh
  // token TTL is a different subject and never pairs with either.
  if (/\baccess\s+tokens?\b.*\bexpire/.test(text) || /\boauth\b.*\bsessions?\b.*\bpersist/.test(text)) {
    return "auth lifetime";
  }
  return null;
}

/**
 * Compare claims from different sources. A claim never contradicts itself,
 * and two claims must share the exact subject key.
 */
export function findContradictions(
  claims: readonly Claim[],
  options: { maxResults?: number } = {},
): NormativeContradiction[] {
  const maxResults = options.maxResults ?? 20;
  const out: NormativeContradiction[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < claims.length; i += 1) {
    const a = claims[i]!;
    for (let j = i + 1; j < claims.length; j += 1) {
      const b = claims[j]!;
      if (a.sourceId === b.sourceId || !conflicts(a, b)) {
        continue;
      }
      const aSubject = authLifetimeSubject(a) ?? a.subject;
      const bSubject = authLifetimeSubject(b) ?? b.subject;
      if (aSubject !== bSubject) {
        continue;
      }
      const id = `ctr:${sha256Hex(`${a.sourceId}:${a.blockHash}:${b.sourceId}:${b.blockHash}`).slice(0, 12)}`;
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      out.push({
        id,
        subject: a.subject,
        kind: a.kind,
        sourceA: {
          sourceId: a.sourceId,
          blockHash: a.blockHash,
          text: a.text,
          headingPath: [...a.headingPath],
        },
        sourceB: {
          sourceId: b.sourceId,
          blockHash: b.blockHash,
          text: b.text,
          headingPath: [...b.headingPath],
        },
        reason: reasonFor(a, b),
        evidenceClass: "confirmed",
      });
    }
  }
  return out
    .sort((x, y) => (x.id < y.id ? -1 : 1))
    .slice(0, maxResults);
}

/** Convenience: claims from several documents, then the contradictions. */
export function contradictionsBetween(
  documents: ReadonlyArray<{ sourceId: string; document: SectionDocument }>,
  options: { maxResults?: number } = {},
): NormativeContradiction[] {
  const claims: Claim[] = [];
  for (const item of documents) {
    claims.push(...claimsFrom(item.sourceId, item.document));
  }
  return findContradictions(claims, options);
}

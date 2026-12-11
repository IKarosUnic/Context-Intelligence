/**
 * Text hygiene. Everything that enters storage passes through here.
 *
 * Rule P5: excerpt and title exist only for user-read sources. This module only
 * caps and normalises; it never decides whose text it is.
 * Rule P9: text is data. Nothing here interprets text as a command.
 */

import { POLICY_V1 } from "./policy";

export interface Capped {
  value: string;
  truncated: boolean;
}

/** Collapse all whitespace runs to one space and trim. */
export function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

/** Keep line breaks, normalise spaces inside each line, drop empty lines. */
export function normaliseLines(input: string): string {
  return input
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

export function capText(input: string, maxChars: number): Capped {
  if (input.length <= maxChars) {
    return { value: input, truncated: false };
  }
  return { value: input.slice(0, maxChars), truncated: true };
}

/**
 * A stored excerpt: at most `excerptChars`, single-line, with an ellipsis when
 * the source was longer. The ellipsis is added after the cap, so the excerpt is
 * at most `excerptChars + 1` characters.
 */
export function toExcerpt(input: string, maxChars = POLICY_V1.excerptChars): Capped {
  const single = collapseWhitespace(input);
  const capped = capText(single, maxChars);
  return capped.truncated
    ? { value: `${capped.value}…`, truncated: true }
    : { value: capped.value, truncated: false };
}

export function toTitle(input: string): Capped {
  return capText(collapseWhitespace(input), POLICY_V1.titleChars);
}

export function toExplanation(input: string): Capped {
  return capText(collapseWhitespace(input), POLICY_V1.explanationChars);
}

export function toUrl(input: string): Capped {
  return capText(input.trim(), POLICY_V1.urlChars);
}

/** Safe short label for logs and summaries. Ids only, never text. */
export function safeSummary(parts: Array<string | number>): string {
  return capText(parts.join(" "), 200).value;
}

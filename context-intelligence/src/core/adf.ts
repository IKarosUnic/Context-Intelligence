/**
 * Atlassian Document Format (ADF) to text and links (tests A1–A6).
 *
 * ADF is untrusted JSON. Every walk is bounded: unknown node types are skipped,
 * text is treated as data, and nothing here executes or interprets content.
 */

export interface AdfNode {
  type: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

const MAX_NODES = 5_000;
const MAX_DEPTH = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asNode(value: unknown): AdfNode | null {
  if (!isRecord(value) || typeof value.type !== "string") {
    return null;
  }
  return value as unknown as AdfNode;
}

/** Block nodes end a line; inline nodes continue it. */
const BLOCK_TYPES = new Set([
  "paragraph",
  "heading",
  "listItem",
  "blockquote",
  "codeBlock",
  "panel",
  "tableRow",
  "rule",
  "expand",
  "decisionList",
  "decisionItem",
  "taskList",
  "taskItem",
  "mediaSingle",
  "mediaGroup",
]);

const SKIPPED_TYPES = new Set(["media", "mention", "emoji", "status", "date", "inlineCard"]);

function walkText(node: unknown, depth: number, budget: { nodes: number }): string {
  if (budget.nodes >= MAX_NODES || depth > MAX_DEPTH) {
    return "";
  }
  budget.nodes += 1;
  const n = asNode(node);
  if (n === null) {
    return "";
  }
  if (n.type === "text") {
    return typeof n.text === "string" ? n.text : "";
  }
  if (n.type === "hardBreak") {
    return "\n";
  }
  if (SKIPPED_TYPES.has(n.type)) {
    return "";
  }

  const parts: string[] = [];
  for (const child of n.content ?? []) {
    const text = walkText(child, depth + 1, budget);
    if (text.length > 0) {
      parts.push(text);
    }
  }
  const joined = parts.join(" ");
  return BLOCK_TYPES.has(n.type) ? `\n${joined}\n` : joined;
}

/** Plain text of a document, one line per block, no empty lines. */
export function adfToText(document: unknown): string {
  const raw = walkText(document, 0, { nodes: 0 });
  return raw
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

export interface PageLink {
  pageId: string;
  url: string;
}

const PAGE_ID_PATTERNS: RegExp[] = [
  /\/wiki\/spaces\/[^/]+\/pages\/(\d+)/,
  /\/wiki\/pages\/(\d+)/,
  /[?&]pageId=(\d+)/,
];

/** Extract a Confluence page id from a wiki URL, or null. */
export function pageIdFromUrl(url: string): string | null {
  for (const pattern of PAGE_ID_PATTERNS) {
    const match = pattern.exec(url);
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

function collectHrefs(node: unknown, depth: number, out: string[], budget: { nodes: number }): void {
  if (budget.nodes >= MAX_NODES || depth > MAX_DEPTH) {
    return;
  }
  budget.nodes += 1;
  const n = asNode(node);
  if (n === null) {
    return;
  }

  for (const mark of n.marks ?? []) {
    if (mark.type === "link" && isRecord(mark.attrs) && typeof mark.attrs.href === "string") {
      out.push(mark.attrs.href);
    }
  }
  if (n.type === "inlineCard" || n.type === "blockCard" || n.type === "embedCard") {
    const url = n.attrs?.url;
    if (typeof url === "string") {
      out.push(url);
    }
  }

  for (const child of n.content ?? []) {
    collectHrefs(child, depth + 1, out, budget);
  }
}

/**
 * Wiki page links inside a document, deduplicated by page id, in document order.
 * Non-wiki URLs are ignored: they are text, not context.
 */
export function extractAdfPageLinks(document: unknown): PageLink[] {
  const hrefs: string[] = [];
  collectHrefs(document, 0, hrefs, { nodes: 0 });

  const seen = new Set<string>();
  const links: PageLink[] = [];
  for (const href of hrefs) {
    const pageId = pageIdFromUrl(href);
    if (pageId === null || seen.has(pageId)) {
      continue;
    }
    seen.add(pageId);
    links.push({ pageId, url: href });
  }
  return links;
}

/**
 * Structural ADF / XHTML section parsing and semantic section diff (L3).
 *
 * A page hash says "something changed". It cannot say *what* changed, and it
 * cannot tell a typo fix from a new acceptance criterion. This module turns an
 * untrusted document into a small, deterministic section tree and compares two
 * trees block by block:
 *
 * - `cosmetic`: same words, different spacing or case.
 * - `contextAdded`: new prose in a non-normative section.
 * - `contextChanged`: prose removed or rewritten in a non-normative section.
 * - `requirementChanged`: a block was added, removed or rewritten in a section
 *   that states requirements, or in a criteria table or list.
 *
 * Everything is bounded and pure: no HTTP, no storage, no clock, no inference
 * that is not derived from the two documents. Every change carries
 * `sourceId` + `sectionId` + `blockHash`, so a consumer can drop a claim whose
 * block is not in the verified set.
 */

import { diffLines, diffWords } from "diff";
import { adfToText, type AdfNode } from "./adf";
import { xhtmlToText } from "./xhtml";
import { sha256Hex } from "./sha256";
import { POLICY_V1 } from "./policy";

export type BlockKind = "paragraph" | "code" | "quote" | "list" | "table" | "other";

export interface SectionBlock {
  kind: BlockKind;
  /** Whitespace-collapsed text as written. */
  text: string;
  /** Case- and punctuation-insensitive key used for comparison. */
  key: string;
  /** `sha256(key)` prefix. Stable for the same words. */
  blockHash: string;
  /** The block states a requirement (modal verb, criteria row). */
  normative: boolean;
}

export interface SectionCriteriaRow {
  text: string;
  blockHash: string;
}

export interface DocumentSection {
  sectionId: string;
  headingPath: string[];
  level: number;
  blocks: SectionBlock[];
  blockHashes: string[];
  /** Normalised text of the whole section. */
  text: string;
  contentHash: string;
  normative: boolean;
  /** Rows or items of a criteria table or list inside the section. */
  criteria: SectionCriteriaRow[];
}

export interface SectionDocument {
  sections: DocumentSection[];
  truncated: boolean;
}

export type SectionChangeKind =
  | "unchanged"
  | "cosmetic"
  | "contextAdded"
  | "contextChanged"
  | "requirementChanged";

export interface SectionEvidence {
  sourceId: string;
  sectionId: string;
  blockHash: string;
  headingPath: string[];
}

export type TextDiffStatus = "added" | "removed" | "unchanged";

export interface TextDiffSegment {
  status: TextDiffStatus;
  value: string;
}

export interface BlockDiffDetail {
  blockHash: string;
  beforeBlockHash?: string;
  mode: "words" | "lines";
  segments: TextDiffSegment[];
}

export const MAX_DIFF_SEGMENTS = 120;

/**
 * Produce structured added/removed/unchanged segments for a single block pair.
 * Uses `diffLines` for multiline content and `diffWords` for inline prose.
 */
export function diffBlockText(
  beforeText: string,
  afterText: string,
): { mode: "words" | "lines"; segments: TextDiffSegment[] } {
  const mode: "words" | "lines" =
    beforeText.includes("\n") || afterText.includes("\n") ? "lines" : "words";
  const parts =
    mode === "lines" ? diffLines(beforeText, afterText) : diffWords(beforeText, afterText);
  const segments: TextDiffSegment[] = parts.slice(0, MAX_DIFF_SEGMENTS).map((part) => ({
    status: part.added ? "added" : part.removed ? "removed" : "unchanged",
    value: part.value,
  }));
  return { mode, segments };
}

function tokenOverlapScore(a: string, b: string): number {
  const tokensA = new Set(a.split(" ").filter((t) => t.length > 0));
  const tokensB = new Set(b.split(" ").filter((t) => t.length > 0));
  if (tokensA.size === 0 || tokensB.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      shared += 1;
    }
  }
  return shared / Math.max(tokensA.size, tokensB.size);
}

function buildBlockDiffs(
  removed: SectionBlock[],
  added: SectionBlock[],
): BlockDiffDetail[] {
  const details: BlockDiffDetail[] = [];
  const usedAdded = new Set<number>();
  const usedRemoved = new Set<number>();

  // Pair removed & added blocks by highest token overlap first (min 0.25)
  const pairs: Array<{ r: number; a: number; score: number }> = [];
  for (let r = 0; r < removed.length; r += 1) {
    for (let a = 0; a < added.length; a += 1) {
      const score = tokenOverlapScore(removed[r]!.key, added[a]!.key);
      if (score >= 0.25) {
        pairs.push({ r, a, score });
      }
    }
  }
  pairs.sort((x, y) => y.score - x.score || x.r - y.r || x.a - y.a);
  for (const pair of pairs) {
    if (usedRemoved.has(pair.r) || usedAdded.has(pair.a)) {
      continue;
    }
    usedRemoved.add(pair.r);
    usedAdded.add(pair.a);
    const beforeBlock = removed[pair.r]!;
    const afterBlock = added[pair.a]!;
    const diff = diffBlockText(beforeBlock.text, afterBlock.text);
    details.push({
      blockHash: afterBlock.blockHash,
      beforeBlockHash: beforeBlock.blockHash,
      mode: diff.mode,
      segments: diff.segments,
    });
  }

  // Fallback positional pairing for remaining blocks
  const leftoverR = removed.map((block, i) => ({ block, i })).filter(({ i }) => !usedRemoved.has(i));
  const leftoverA = added.map((block, i) => ({ block, i })).filter(({ i }) => !usedAdded.has(i));
  const pairCount = Math.min(leftoverR.length, leftoverA.length);
  for (let k = 0; k < pairCount; k += 1) {
    const beforeBlock = leftoverR[k]!.block;
    const afterBlock = leftoverA[k]!.block;
    const diff = diffBlockText(beforeBlock.text, afterBlock.text);
    details.push({
      blockHash: afterBlock.blockHash,
      beforeBlockHash: beforeBlock.blockHash,
      mode: diff.mode,
      segments: diff.segments,
    });
  }

  for (let k = pairCount; k < leftoverR.length; k += 1) {
    const beforeBlock = leftoverR[k]!.block;
    details.push({
      blockHash: beforeBlock.blockHash,
      beforeBlockHash: beforeBlock.blockHash,
      mode: beforeBlock.text.includes("\n") ? "lines" : "words",
      segments: [{ status: "removed", value: beforeBlock.text }],
    });
  }

  for (let k = pairCount; k < leftoverA.length; k += 1) {
    const afterBlock = leftoverA[k]!.block;
    details.push({
      blockHash: afterBlock.blockHash,
      mode: afterBlock.text.includes("\n") ? "lines" : "words",
      segments: [{ status: "added", value: afterBlock.text }],
    });
  }

  return details.slice(0, MAX_CHANGE_TEXTS);
}

export interface SectionChange {
  sectionId: string;
  headingPath: string[];
  changeKind: SectionChangeKind;
  /** Normalised text of added blocks, bounded. */
  addedBlocks: string[];
  removedBlocks: string[];
  /** A block kept its place but changed its wording beyond formatting. */
  changedBlocks: string[];
  removedBlockHashes: string[];
  addedBlockHashes: string[];
  /** Word/line-level diff segments attached when `changeKind === "requirementChanged"`. */
  blockDiffs?: BlockDiffDetail[];
  evidence: SectionEvidence[];
  truncated: boolean;
}

export interface SectionDiff {
  sourceId: string;
  changes: SectionChange[];
  unchangedCount: number;
  cosmeticCount: number;
  contextCount: number;
  requirementChangeCount: number;
  truncated: boolean;
}

/** Small reference a blast-radius entry can carry: no text, only ids. */
export interface SectionChangeRef {
  sectionId: string;
  headingPath: string[];
  changeKind: SectionChangeKind;
}

export function sectionChangeRef(change: SectionChange): SectionChangeRef {
  return {
    sectionId: change.sectionId,
    headingPath: [...change.headingPath],
    changeKind: change.changeKind,
  };
}

export const MAX_CHANGE_TEXTS = 20;

const NORMATIVE_HEADING =
  /(requirement|acceptance|criteria|criteri[oa]|contract|specification|spec\b|normativ|security|compliance|scope|api|schema|regla|reglas|requisit|obligator|definition of done|dod\b)/i;

/** Words that mark a sentence as an obligation. Kept small and explicit. */
const OBLIGATION_WORDS =
  /\b(must|shall|required|requires|requirement|mandatory|cannot|prohibited|not allowed|should not|must not|debe|debera|deberá|obligatorio|no debe|prohibido|requisito|requerido)\b/i;

const NEGATIVE_WORDS =
  /\b(must not|shall not|cannot|may not|prohibited|not allowed|should not|no debe|prohibido)\b/i;

function normaliseText(text: string): string {
  return text.replace(/[ \t\r\n]+/g, " ").trim();
}

/** Comparison key: case, punctuation and spacing do not change it. */
export function comparisonKey(text: string): string {
  return normaliseText(text)
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function blockHashOf(text: string): string {
  return sha256Hex(`block:${comparisonKey(text)}`).slice(0, 16);
}

export function isNormativeHeading(headingPath: string[]): boolean {
  return headingPath.some((part) => NORMATIVE_HEADING.test(part));
}

export function isObligationText(text: string): boolean {
  return OBLIGATION_WORDS.test(text);
}

export function isNegativeObligation(text: string): boolean {
  return NEGATIVE_WORDS.test(text);
}

export function sectionIdFor(headingPath: string[]): string {
  const key = headingPath.length === 0 ? "#body" : headingPath.join(" / ");
  return `sec:${sha256Hex(`section:${key}`).slice(0, 12)}`;
}

function makeBlock(kind: BlockKind, rawText: string): SectionBlock | null {
  const text = normaliseText(rawText);
  if (text.length === 0) {
    return null;
  }
  const key = comparisonKey(text);
  if (key.length === 0) {
    return null;
  }
  return {
    kind,
    text,
    key,
    blockHash: sha256Hex(`block:${key}`).slice(0, 16),
    normative: isObligationText(text),
  };
}

interface SectionDraft {
  headingPath: string[];
  level: number;
  blocks: SectionBlock[];
}

function finishSection(draft: SectionDraft): DocumentSection {
  const normative =
    isNormativeHeading(draft.headingPath) || draft.blocks.some((block) => block.normative);
  const criteria: SectionCriteriaRow[] = [];
  if (normative) {
    for (const block of draft.blocks) {
      if (block.kind === "list" || block.kind === "table") {
        for (const line of block.text.split("\n")) {
          const text = normaliseText(line);
          if (text.length === 0) {
            continue;
          }
          criteria.push({ text, blockHash: blockHashOf(text) });
        }
      }
    }
  }
  const text = draft.blocks
    .map((block) => block.text)
    .join("\n")
    .trim();
  return {
    sectionId: sectionIdFor(draft.headingPath),
    headingPath: [...draft.headingPath],
    level: draft.level,
    blocks: draft.blocks,
    blockHashes: draft.blocks.map((block) => block.blockHash),
    text,
    contentHash: sha256Hex(`section:${text}`).slice(0, 16),
    normative,
    criteria,
  };
}

function kindForAdfNode(type: string): BlockKind {
  if (type === "codeBlock" || type === "panel") {
    return "code";
  }
  if (type === "blockquote") {
    return "quote";
  }
  if (type === "bulletList" || type === "orderedList" || type === "taskList" || type === "decisionList") {
    return "list";
  }
  if (type === "table") {
    return "table";
  }
  if (type === "paragraph" || type === "expand") {
    return "paragraph";
  }
  return "other";
}

function asNode(value: unknown): AdfNode | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  const node = value as AdfNode;
  return typeof node.type === "string" ? node : null;
}

/**
 * Build a section tree from ADF. A heading opens a section; its level nests it
 * under the previous lower-level headings. Content before the first heading
 * lives in the body section with an empty path.
 */
export function sectionsFromAdf(document: unknown): SectionDocument {
  const root = asNode(document);
  const drafts: SectionDraft[] = [];
  let current: SectionDraft = { headingPath: [], level: 0, blocks: [] };
  drafts.push(current);
  const stack: Array<{ level: number; text: string }> = [];
  let truncated = false;
  let blockCount = 0;

  const children = root?.content ?? [];
  for (const child of children) {
    const node = asNode(child);
    if (node === null) {
      continue;
    }
    if (node.type === "heading") {
      const level = typeof node.attrs?.level === "number" ? node.attrs.level : 1;
      const text = normaliseText(adfToText(node));
      if (text.length === 0) {
        continue;
      }
      while (stack.length > 0 && (stack[stack.length - 1]?.level ?? 0) >= level) {
        stack.pop();
      }
      stack.push({ level, text });
      current = { headingPath: stack.map((item) => item.text), level, blocks: [] };
      drafts.push(current);
      continue;
    }
    if (blockCount >= POLICY_V1.maxSectionBlocks) {
      truncated = true;
      break;
    }
    const block = makeBlock(kindForAdfNode(node.type), adfToText(node));
    if (block !== null) {
      current.blocks.push(block);
      blockCount += 1;
    }
  }

  const sections = drafts.filter((draft) => draft.blocks.length > 0).map(finishSection);
  return { sections, truncated };
}

const XHTML_TOKEN =
  /<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>|<(p|li|tr|pre|blockquote|div|td|th)\b[^>]*>([\s\S]*?)<\/\3>/gi;

/**
 * Build a section tree from Confluence storage-format XHTML.
 * Tolerant by design: unmatched tags degrade to text, never to an error.
 */
export function sectionsFromXhtml(html: string): SectionDocument {
  const bounded =
    html.length > POLICY_V1.maxSectionInputChars
      ? html.slice(0, POLICY_V1.maxSectionInputChars)
      : html;
  const truncated = bounded.length < html.length;

  const drafts: SectionDraft[] = [];
  let current: SectionDraft = { headingPath: [], level: 0, blocks: [] };
  drafts.push(current);
  const stack: Array<{ level: number; text: string }> = [];
  let blockCount = 0;
  let sawToken = false;

  XHTML_TOKEN.lastIndex = 0;
  let match = XHTML_TOKEN.exec(bounded);
  while (match !== null) {
    sawToken = true;
    const headingTag = match[1];
    if (headingTag !== undefined) {
      const level = Number.parseInt(headingTag.slice(1), 10);
      const text = normaliseText(xhtmlToText(match[2] ?? ""));
      if (text.length > 0 && !Number.isNaN(level)) {
        while (stack.length > 0 && (stack[stack.length - 1]?.level ?? 0) >= level) {
          stack.pop();
        }
        stack.push({ level, text });
        current = { headingPath: stack.map((item) => item.text), level, blocks: [] };
        drafts.push(current);
      }
    } else if (blockCount < POLICY_V1.maxSectionBlocks) {
      const tag = (match[3] ?? "").toLowerCase();
      const kind: BlockKind =
        tag === "li" ? "list" : tag === "tr" || tag === "td" || tag === "th" ? "table" : tag === "pre" ? "code" : "paragraph";
      const block = makeBlock(kind, xhtmlToText(match[4] ?? ""));
      if (block !== null) {
        current.blocks.push(block);
        blockCount += 1;
      }
    }
    match = XHTML_TOKEN.exec(bounded);
  }

  if (!sawToken) {
    const block = makeBlock("paragraph", xhtmlToText(bounded));
    if (block !== null) {
      current.blocks.push(block);
    }
  }

  const sections = drafts.filter((draft) => draft.blocks.length > 0).map(finishSection);
  return { sections, truncated };
}

interface SectionPair {
  added: SectionBlock[];
  removed: SectionBlock[];
  matched: Array<{ before: SectionBlock; after: SectionBlock }>;
}

function compareBlocks(before: SectionBlock[], after: SectionBlock[]): SectionPair {
  // Greedy match: a before block takes the first unused after block with the
  // same key. Bounded by POLICY_V1.maxSectionBlocks on both sides.
  const used = new Array<boolean>(after.length).fill(false);
  const removed: SectionBlock[] = [];
  const matched: Array<{ before: SectionBlock; after: SectionBlock }> = [];

  for (const block of before) {
    const index = after.findIndex((item, position) => !used[position] && item.key === block.key);
    if (index >= 0) {
      used[index] = true;
      matched.push({ before: block, after: after[index] as SectionBlock });
      continue;
    }
    removed.push(block);
  }

  const added = after.filter((_block, position) => used[position] !== true);
  return { added, removed, matched };
}

function sectionLabel(change: { headingPath: string[]; sectionId: string }): string {
  return change.headingPath.length === 0 ? "document body" : change.headingPath.join(" / ");
}

function decideChangeKind(
  pair: SectionPair,
  section: DocumentSection,
  cosmeticOnly: boolean,
): SectionChangeKind {
  if (pair.added.length === 0 && pair.removed.length === 0) {
    return cosmeticOnly ? "cosmetic" : "unchanged";
  }
  if (section.normative) {
    return "requirementChanged";
  }
  if (pair.removed.length === 0) {
    return "contextAdded";
  }
  return "contextChanged";
}

/**
 * Compare two section trees from the same source.
 * Sections match by heading path. A renamed heading shows as one removed
 * section and one added section: that is honest, not a guess.
 */
export function diffSectionDocuments(
  before: SectionDocument,
  after: SectionDocument,
  sourceId: string,
): SectionDiff {
  const afterByPath = new Map<string, DocumentSection>();
  for (const section of after.sections) {
    afterByPath.set(section.headingPath.join("\u0000"), section);
  }
  const seen = new Set<string>();
  const changes: SectionChange[] = [];

  for (const section of before.sections) {
    const pathKey = section.headingPath.join("\u0000");
    const partner = afterByPath.get(pathKey);
    seen.add(pathKey);
    if (partner === undefined) {
      const changeKind: SectionChangeKind = section.normative ? "requirementChanged" : "contextChanged";
      const removedSlice = section.blocks.slice(0, MAX_CHANGE_TEXTS);
      const blockDiffs: BlockDiffDetail[] | undefined =
        changeKind === "requirementChanged" ? buildBlockDiffs(removedSlice, []) : undefined;
      const change: SectionChange = {
        sectionId: section.sectionId,
        headingPath: [...section.headingPath],
        changeKind,
        addedBlocks: [],
        removedBlocks: removedSlice.map((block) => block.text),
        changedBlocks: [],
        removedBlockHashes: section.blockHashes.slice(0, MAX_CHANGE_TEXTS),
        addedBlockHashes: [],
        ...(blockDiffs && blockDiffs.length > 0 ? { blockDiffs } : {}),
        evidence: section.blockHashes.slice(0, MAX_CHANGE_TEXTS).map((blockHash) => ({
          sourceId,
          sectionId: section.sectionId,
          blockHash,
          headingPath: [...section.headingPath],
        })),
        truncated: section.blocks.length > MAX_CHANGE_TEXTS,
      };
      changes.push(change);
      continue;
    }

    const pair = compareBlocks(section.blocks, partner.blocks);
    const cosmeticOnly = pair.matched.some(({ before: b, after: a }) => b.text !== a.text);
    const changeKind = decideChangeKind(pair, partner, cosmeticOnly);
    if (changeKind === "unchanged") {
      continue;
    }
    const added = pair.added.slice(0, MAX_CHANGE_TEXTS);
    const removed = pair.removed.slice(0, MAX_CHANGE_TEXTS);
    const blockDiffs: BlockDiffDetail[] | undefined =
      changeKind === "requirementChanged" ? buildBlockDiffs(removed, added) : undefined;
    const evidenceHashes = [
      ...removed.map((block) => block.blockHash),
      ...added.map((block) => block.blockHash),
      ...pair.matched.filter(({ before: b, after: a }) => b.text !== a.text).map(({ after: a }) => a.blockHash),
    ];
    changes.push({
      sectionId: partner.sectionId,
      headingPath: [...partner.headingPath],
      changeKind,
      addedBlocks: added.map((block) => block.text),
      removedBlocks: removed.map((block) => block.text),
      changedBlocks: pair.matched
        .filter(({ before: b, after: a }) => b.text !== a.text && b.key !== a.key)
        .slice(0, MAX_CHANGE_TEXTS)
        .map(({ after: a }) => a.text),
      removedBlockHashes: removed.map((block) => block.blockHash),
      addedBlockHashes: added.map((block) => block.blockHash),
      ...(blockDiffs && blockDiffs.length > 0 ? { blockDiffs } : {}),
      evidence: [...new Set(evidenceHashes)].map((blockHash) => ({
        sourceId,
        sectionId: partner.sectionId,
        blockHash,
        headingPath: [...partner.headingPath],
      })),
      truncated: pair.added.length > MAX_CHANGE_TEXTS || pair.removed.length > MAX_CHANGE_TEXTS,
    });
  }

  for (const section of after.sections) {
    const pathKey = section.headingPath.join("\u0000");
    if (seen.has(pathKey)) {
      continue;
    }
    const changeKind: SectionChangeKind = section.normative ? "requirementChanged" : "contextAdded";
    const addedSlice = section.blocks.slice(0, MAX_CHANGE_TEXTS);
    const blockDiffs: BlockDiffDetail[] | undefined =
      changeKind === "requirementChanged" ? buildBlockDiffs([], addedSlice) : undefined;
    changes.push({
      sectionId: section.sectionId,
      headingPath: [...section.headingPath],
      changeKind,
      addedBlocks: addedSlice.map((block) => block.text),
      removedBlocks: [],
      changedBlocks: [],
      removedBlockHashes: [],
      addedBlockHashes: section.blockHashes.slice(0, MAX_CHANGE_TEXTS),
      ...(blockDiffs && blockDiffs.length > 0 ? { blockDiffs } : {}),
      evidence: section.blockHashes.slice(0, MAX_CHANGE_TEXTS).map((blockHash) => ({
        sourceId,
        sectionId: section.sectionId,
        blockHash,
        headingPath: [...section.headingPath],
      })),
      truncated: section.blocks.length > MAX_CHANGE_TEXTS,
    });
  }

  changes.sort((a, b) =>
    a.changeKind === b.changeKind
      ? a.sectionId < b.sectionId
        ? -1
        : 1
      : a.changeKind < b.changeKind
        ? -1
        : 1,
  );

  const requirementChangeCount = changes.filter(
    (change) => change.changeKind === "requirementChanged",
  ).length;
  const cosmeticCount = changes.filter((change) => change.changeKind === "cosmetic").length;
  const contextCount = changes.filter(
    (change) => change.changeKind === "contextAdded" || change.changeKind === "contextChanged",
  ).length;

  return {
    sourceId,
    changes,
    unchangedCount: before.sections.length - changes.length >= 0 ? Math.max(0, before.sections.length - changes.length) : 0,
    cosmeticCount,
    contextCount,
    requirementChangeCount,
    truncated:
      before.truncated ||
      after.truncated ||
      changes.some((change) => change.truncated),
  };
}

/** Evidence ids in the `sourceId#blockHash` form used by briefs and gaps. */
export function sectionEvidenceIds(change: SectionChange): string[] {
  return change.evidence.map((item) => `${item.sourceId}#${item.blockHash}`);
}

/** One sentence per changed section. Deterministic, no invention. */
export function explainSectionDiff(diff: SectionDiff): string {
  if (diff.changes.length === 0) {
    return `No structural section change was detected in ${diff.sourceId}.`;
  }
  const parts = diff.changes.slice(0, MAX_CHANGE_TEXTS).map((change) => {
    const label = sectionLabel(change);
    const hashes = change.evidence.map((item) => item.blockHash).slice(0, 3).join(", ");
    switch (change.changeKind) {
      case "cosmetic":
        return `${label}: formatting only (blocks ${hashes}).`;
      case "contextAdded":
        return `${label}: ${change.addedBlocks.length} paragraph(s) added (blocks ${hashes}).`;
      case "contextChanged":
        return `${label}: ${change.removedBlocks.length} paragraph(s) removed or rewritten (blocks ${hashes}).`;
      case "requirementChanged":
        return `${label}: requirement content changed, ${change.addedBlockHashes.length} added and ${change.removedBlockHashes.length} removed block(s) (blocks ${hashes}).`;
      default:
        return `${label}: unchanged.`;
    }
  });
  return parts.join(" ");
}

export interface StoredSectionDocument {
  id: string;
  cloudId: string;
  /** SourceRecord id the tree was built from (`page:12345`). */
  sourceId: string;
  /** Content hash of that record when the tree was built. */
  contentHash: string;
  sections: DocumentSection[];
  truncated: boolean;
  builtAt: string;
}

/** Stable id for one stored section tree. */
export function sectionDocumentId(sourceId: string): string {
  return `sections:${sourceId}`;
}

/**
 * Verified block keys for a document, in the `sourceId::blockHash` form that
 * the structured extractor checks. Only blocks read in this request belong
 * here: the caller builds the set from its own verified read.
 */
export function verifiedBlockKeys(
  sourceId: string,
  document: SectionDocument,
): Set<string> {
  const keys = new Set<string>();
  for (const section of document.sections) {
    for (const blockHash of section.blockHashes) {
      keys.add(`${sourceId}::${blockHash}`);
    }
  }
  return keys;
}

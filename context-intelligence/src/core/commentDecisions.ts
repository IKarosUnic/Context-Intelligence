/**
 * P4: Pure comment decision mining (Jira comments → Confluence ADR/spec).
 *
 * Zero imports from `adapters`, `rovo`, `intelligence`, or `@forge/*`.
 * Reuses `contradictions.ts`, `adfDiff.ts`, `xhtml.ts` and `sha256.ts` so every
 * decision cites verified `sourceId#blockHash` evidence and never modifies or
 * deletes existing page content.
 */

import {
  blockHashOf,
  sectionsFromAdf,
  type SectionDocument,
} from "./adfDiff";
import {
  claimsFrom,
  contradictionsBetween,
  type Claim,
} from "./contradictions";
import { sha256Hex } from "./sha256";
import { xhtmlToText } from "./xhtml";

export interface JiraCommentInput {
  id: string;
  authorDisplayName: string | null;
  authorAccountId: string | null;
  created: string;
  body: unknown;
}

export type CommentDecisionKind = "contradicts" | "extends";

export interface CommentDecision {
  id: string;
  issueKey: string;
  commentId: string;
  author: string | null;
  createdAt: string;
  issueUrl: string | null;
  /** `comment:KEY:ID` — no `#` because `#` separates `sourceId#blockHash`. */
  sourceId: string;
  blockHash: string;
  text: string;
  subject: string;
  kind: CommentDecisionKind;
  targetPageSourceId: string;
  targetPageId: string;
  targetBlockHash: string | null;
  targetHeadingPath: string[];
  targetText: string | null;
  evidenceIds: string[];
}

export interface ExtractCommentDecisionsInput {
  issueKey: string;
  issueUrl: string | null;
  comments: readonly JiraCommentInput[];
  /** Already `asUser()`-verified Confluence page documents (`page:<id>`). */
  linkedDocuments: ReadonlyArray<{ sourceId: string; document: SectionDocument }>;
  maxResults?: number;
}

export function commentSourceId(issueKey: string, commentId: string): string {
  return `comment:${issueKey.trim().toUpperCase()}:${commentId.trim()}`;
}

function pageIdFromSourceId(sourceId: string): string | null {
  return /^page:(\d+)$/.exec(sourceId)?.[1] ?? null;
}

function decisionIdFor(
  commentId: string,
  blockHash: string,
  targetPageSourceId: string,
): string {
  return `cd:${sha256Hex(`${commentId}|${blockHash}|${targetPageSourceId}`).slice(0, 12)}`;
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "must", "shall", "should",
  "after", "before", "into", "onto", "over", "under", "than", "then", "when", "where",
  "have", "has", "had", "been", "being", "are", "was", "were", "will", "would",
  "could", "may", "might", "can", "not", "only", "also", "more", "less", "all", "any",
  "each", "every", "note", "reduced", "changed", "updated",
  "para", "con", "por", "que", "los", "las", "del", "una", "uno", "como", "pero",
  "mas", "más", "sin", "sobre", "entre", "debe", "deben", "tras", "desde", "hasta",
  "antes", "despues", "después", "esto", "esta", "estos", "estas",
]);

function normalizeTerm(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.length >= 5 && lower.endsWith("s") && !lower.endsWith("ss")) {
    return lower.slice(0, -1);
  }
  return lower;
}

function termsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const part of text.toLowerCase().split(/[^a-z0-9áéíóúüñ]+/i)) {
    if (part.length < 3 || /^\d+$/.test(part) || STOPWORDS.has(part)) {
      continue;
    }
    const norm = normalizeTerm(part);
    if (!STOPWORDS.has(norm)) {
      out.add(norm);
    }
  }
  return out;
}

function bestTargetForClaim(
  claim: Claim,
  pages: ReadonlyArray<{ sourceId: string; pageId: string; document: SectionDocument }>,
): {
  sourceId: string;
  pageId: string;
  blockHash: string | null;
  headingPath: string[];
  text: string | null;
} | null {
  if (pages.length === 0) {
    return null;
  }
  const claimTerms = termsOf(`${claim.subject} ${claim.text}`);
  let best: {
    sourceId: string;
    pageId: string;
    blockHash: string | null;
    headingPath: string[];
    text: string | null;
    score: number;
  } | null = null;

  for (const page of pages) {
    let pageBest: {
      blockHash: string | null;
      headingPath: string[];
      text: string | null;
      score: number;
    } = { blockHash: null, headingPath: [], text: null, score: 0 };

    for (const section of page.document.sections) {
      const headingTerms = termsOf(section.headingPath.join(" "));
      for (const block of section.blocks) {
        if (block.text.trim().length === 0) {
          continue;
        }
        const blockTerms = termsOf(block.text);
        let overlap = 0;
        for (const term of claimTerms) {
          if (headingTerms.has(term)) {
            overlap += 2;
          }
          if (blockTerms.has(term)) {
            overlap += 1;
          }
        }
        if (pageBest.blockHash === null || overlap > pageBest.score) {
          pageBest = {
            blockHash: block.blockHash,
            headingPath: [...section.headingPath],
            text: block.text,
            score: overlap,
          };
        }
      }
    }

    if (best === null || pageBest.score > best.score) {
      best = {
        sourceId: page.sourceId,
        pageId: page.pageId,
        blockHash: pageBest.blockHash,
        headingPath: pageBest.headingPath,
        text: pageBest.text,
        score: pageBest.score,
      };
    }
  }

  return best === null
    ? null
    : {
        sourceId: best.sourceId,
        pageId: best.pageId,
        blockHash: best.blockHash,
        headingPath: best.headingPath,
        text: best.text,
      };
}

/**
 * Detect normative agreements or technical changes in Jira comments that
 * contradict or extend verified linked Confluence page sections.
 */
export function extractCommentDecisions(
  input: ExtractCommentDecisionsInput,
): CommentDecision[] {
  const issueKey = input.issueKey.trim().toUpperCase();
  const maxResults = input.maxResults ?? 20;

  const verifiedPages: Array<{ sourceId: string; pageId: string; document: SectionDocument }> = [];
  for (const item of input.linkedDocuments) {
    const pageId = pageIdFromSourceId(item.sourceId);
    if (pageId === null) {
      continue;
    }
    verifiedPages.push({ sourceId: item.sourceId, pageId, document: item.document });
  }
  if (verifiedPages.length === 0 || input.comments.length === 0) {
    return [];
  }

  const commentBySource = new Map<string, JiraCommentInput>();
  const commentDocs: Array<{ sourceId: string; document: SectionDocument }> = [];

  for (const comment of input.comments) {
    if (!comment.id || comment.id.trim().length === 0) {
      continue;
    }
    const document = sectionsFromAdf(comment.body);
    const hasText = document.sections.some((s) =>
      s.blocks.some((b) => b.text.trim().length > 0),
    );
    if (!hasText) {
      continue;
    }
    const srcId = commentSourceId(issueKey, comment.id);
    commentBySource.set(srcId, comment);
    commentDocs.push({ sourceId: srcId, document });
  }

  if (commentDocs.length === 0) {
    return [];
  }

  const pageDocsForCompare = verifiedPages.map((p) => ({
    sourceId: p.sourceId,
    document: p.document,
  }));

  const decisions: CommentDecision[] = [];
  const seenIds = new Set<string>();
  const contradictedCommentBlocks = new Set<string>();

  // 1. Contradictions between a Jira comment and a linked Confluence page.
  const contradictions = contradictionsBetween(
    [...commentDocs, ...pageDocsForCompare],
    { maxResults: Math.max(maxResults * 2, 40) },
  );
  for (const ctr of contradictions) {
    const aIsComment = ctr.sourceA.sourceId.startsWith("comment:");
    const bIsComment = ctr.sourceB.sourceId.startsWith("comment:");
    const aIsPage = ctr.sourceA.sourceId.startsWith("page:");
    const bIsPage = ctr.sourceB.sourceId.startsWith("page:");
    if (!(aIsComment && bIsPage) && !(bIsComment && aIsPage)) {
      continue;
    }
    const commentSide = aIsComment ? ctr.sourceA : ctr.sourceB;
    const pageSide = aIsPage ? ctr.sourceA : ctr.sourceB;
    const comment = commentBySource.get(commentSide.sourceId);
    const pageId = pageIdFromSourceId(pageSide.sourceId);
    if (!comment || pageId === null) {
      continue;
    }
    const id = decisionIdFor(comment.id, commentSide.blockHash, pageSide.sourceId);
    if (seenIds.has(id)) {
      continue;
    }
    seenIds.add(id);
    contradictedCommentBlocks.add(`${commentSide.sourceId}#${commentSide.blockHash}`);
    decisions.push({
      id,
      issueKey,
      commentId: comment.id,
      author: comment.authorDisplayName,
      createdAt: comment.created,
      issueUrl: input.issueUrl,
      sourceId: commentSide.sourceId,
      blockHash: commentSide.blockHash,
      text: commentSide.text,
      subject: ctr.subject,
      kind: "contradicts",
      targetPageSourceId: pageSide.sourceId,
      targetPageId: pageId,
      targetBlockHash: pageSide.blockHash,
      targetHeadingPath: [...pageSide.headingPath],
      targetText: pageSide.text,
      evidenceIds: [
        `${commentSide.sourceId}#${commentSide.blockHash}`,
        `${pageSide.sourceId}#${pageSide.blockHash}`,
      ],
    });
  }

  // 2. Extensions: normative claims in comments whose subject is absent from all linked pages.
  const pageSubjects = new Set<string>();
  for (const page of verifiedPages) {
    for (const claim of claimsFrom(page.sourceId, page.document)) {
      pageSubjects.add(claim.subject);
    }
  }

  for (const doc of commentDocs) {
    const comment = commentBySource.get(doc.sourceId);
    if (!comment) {
      continue;
    }
    for (const claim of claimsFrom(doc.sourceId, doc.document)) {
      if (contradictedCommentBlocks.has(`${doc.sourceId}#${claim.blockHash}`)) {
        continue;
      }
      if (pageSubjects.has(claim.subject)) {
        continue;
      }
      const target = bestTargetForClaim(claim, verifiedPages);
      if (target === null) {
        continue;
      }
      const id = decisionIdFor(comment.id, claim.blockHash, target.sourceId);
      if (seenIds.has(id)) {
        continue;
      }
      seenIds.add(id);
      const evidenceIds = [
        `${doc.sourceId}#${claim.blockHash}`,
        ...(target.blockHash !== null ? [`${target.sourceId}#${target.blockHash}`] : []),
      ];
      decisions.push({
        id,
        issueKey,
        commentId: comment.id,
        author: comment.authorDisplayName,
        createdAt: comment.created,
        issueUrl: input.issueUrl,
        sourceId: doc.sourceId,
        blockHash: claim.blockHash,
        text: claim.text,
        subject: claim.subject,
        kind: "extends",
        targetPageSourceId: target.sourceId,
        targetPageId: target.pageId,
        targetBlockHash: target.blockHash,
        targetHeadingPath: target.headingPath,
        targetText: target.text,
        evidenceIds,
      });
    }
  }

  return decisions
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, maxResults);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHttpsUrl(raw: string | null): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.startsWith("https://") ? trimmed : null;
}

/**
 * Render one Confluence storage `<p>` block recording a rescued Jira comment
 * decision. Strictly escapes all user-controlled text and allows only `https://`
 * links.
 */
export function buildDecisionInsertXhtml(decision: CommentDecision): string {
  const safeIssueKey = escapeXml(decision.issueKey);
  const safeAuthor = escapeXml(decision.author && decision.author.trim().length > 0 ? decision.author.trim() : "usuario");
  const safeDate = escapeXml(decision.createdAt);
  const safeText = escapeXml(decision.text.replace(/[ \t\r\n]+/g, " ").trim());
  const safeEvidence = escapeXml(decision.evidenceIds.join(", "));
  const safeId = escapeXml(decision.id);
  const url = safeHttpsUrl(decision.issueUrl);
  const issueRef =
    url !== null ? `<a href="${escapeXml(url)}">${safeIssueKey}</a>` : safeIssueKey;

  return `<p>Decisión rescatada de Jira ${issueRef} (comentario de ${safeAuthor} el ${safeDate}): ${safeText} — Evidencia: ${safeEvidence} [ci-decision:${safeId}]</p>`;
}

export type InsertDecisionResult =
  | {
      ok: true;
      patchedXhtml: string;
      insertedXhtml: string;
      afterText: string;
    }
  | {
      ok: false;
      reason: "ALREADY_PRESENT";
    };

/**
 * Insert the decision paragraph right after the target block (matching its
 * normalised `blockHashOf`), or append at the end if `targetBlockHash` is null
 * or no longer present. Never deletes or alters existing sections.
 */
export function insertDecisionIntoStorage(
  storageXhtml: string,
  decision: CommentDecision,
): InsertDecisionResult {
  const marker = `[ci-decision:${decision.id}]`;
  if (storageXhtml.includes(marker)) {
    return { ok: false, reason: "ALREADY_PRESENT" };
  }

  const insertedXhtml = buildDecisionInsertXhtml(decision);
  const afterText = xhtmlToText(insertedXhtml).replace(/[ \t\r\n]+/g, " ").trim();

  if (decision.targetBlockHash !== null && decision.targetBlockHash.trim().length > 0) {
    const target = decision.targetBlockHash.trim().toLowerCase();
    const blockRegex = /<(p|li|td|th|blockquote|pre)(\b[^>]*)>([\s\S]*?)<\/\1>/gi;
    let match: RegExpExecArray | null;
    while ((match = blockRegex.exec(storageXhtml)) !== null) {
      const inner = match[3] ?? "";
      const blockText = xhtmlToText(inner).replace(/[ \t\r\n]+/g, " ").trim();
      if (blockText.length === 0) {
        continue;
      }
      if (blockHashOf(blockText) === target) {
        const insertAt = match.index + match[0].length;
        const patchedXhtml =
          storageXhtml.slice(0, insertAt) + insertedXhtml + storageXhtml.slice(insertAt);
        return { ok: true, patchedXhtml, insertedXhtml, afterText };
      }
    }
  }

  const patchedXhtml = `${storageXhtml}${insertedXhtml}`;
  return { ok: true, patchedXhtml, insertedXhtml, afterText };
}

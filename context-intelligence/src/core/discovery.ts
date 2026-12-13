/**
 * L8: deterministic discovery of unlinked but relevant context.
 *
 * The engine sees only the candidates the caller already read as the user.
 * It cannot suggest a page the user may not read, because such a page is
 * never in its input. Every suggestion cites the exact blocks that matched,
 * and its evidence class is `suggested_discovery`: a lead, never a confirmed
 * relationship.
 *
 * Scoring is explainable and bounded:
 * - idf-weighted term coverage (rare technical terms count more),
 * - entity overlap (acronyms, identifiers, protocols, HTTP codes),
 * - a strict score and matched-term threshold.
 */

import MiniSearch from "minisearch";
import type { SectionDocument } from "./adfDiff";

export interface DiscoveryBlock {
  blockHash: string;
  text: string;
}

export interface DiscoverySection {
  sectionId: string;
  headingPath: string[];
  blocks: DiscoveryBlock[];
}

export interface DiscoveryDocument {
  sourceId: string;
  kind: "confluencePage" | "jiraIssue";
  title: string;
  sections: DiscoverySection[];
}

export interface DiscoveryQuery {
  issueKey: string;
  title: string;
  text: string;
  sections?: DiscoverySection[];
}

export interface DiscoveryEvidence {
  sourceId: string;
  blockHash: string;
  headingPath: string[];
}

export interface DiscoveryMatch {
  sourceId: string;
  kind: DiscoveryDocument["kind"];
  title: string;
  score: number;
  matchedTerms: string[];
  evidence: DiscoveryEvidence[];
  evidenceClass: "suggested_discovery";
}

export interface DiscoveryOptions {
  minScore?: number;
  minMatchedTerms?: number;
  maxResults?: number;
  /** Sources already linked to the issue: never suggested again. */
  excludeSourceIds?: ReadonlySet<string>;
  /** MiniSearch fuzzy edit-distance factor (or boolean). Default: 0.2 for terms >= 5 chars. */
  fuzzy?: number | boolean;
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "must", "shall", "should",
  "debe", "debera", "deberá", "para", "con", "que", "los", "las", "del", "una",
  "uno", "por", "como", "when", "then", "than", "into", "over", "under", "not",
  "are", "was", "were", "has", "have", "had", "will", "can", "may", "its",
  "their", "there", "these", "those", "all", "any", "each", "more", "most",
  "other", "some", "such", "only", "own", "same", "too", "very", "just", "also",
  "per", "sin", "sobre", "entre", "cada", "todo", "toda", "todos", "todas",
  "sistema", "debe", "puede", "ser", "está", "esta", "son", "una", "unos",
]);

const TECH_TERMS = new Set([
  "http", "https", "ttl", "oauth", "oauth2", "jwt", "saml", "tls", "api", "sdk",
  "json", "yaml", "sql", "cache", "token", "webhook", "rest", "grpc", "redis",
  "kafka", "cdn", "adf", "kvs", "forge", "jira", "confluence",
]);

/**
 * Plurals of technical terms count as the term itself: "sessions" is the same
 * entity as "session", "tokens" the same as "token". Without this, pluralised
 * prose loses the match against a singular query (live E2E: CI-4 "session
 * timeout and token refresh" vs the ADR page "OAuth sessions ... persist").
 */
const PLURAL_TECH_TERMS: ReadonlyMap<string, string> = new Map<string, string>(
  [...TECH_TERMS].map((term) => [`${term}s`, term] as const),
);

function canonicalEntity(value: string): string {
  const lowered = value.toLowerCase();
  return PLURAL_TECH_TERMS.get(lowered) ?? lowered;
}

const TOKEN_SPLIT = /[^a-z0-9áéíóúüñ]+/i;

/**
 * Stem a token to its singular form, so prose plurals match query terms.
 * Only a trailing "s" is dropped, and only for words longer than 4 chars,
 * so "access" keeps its sense (ends in "ss", never stripped) and short
 * words are untouched. This is a match aid, not a linguistic stemmer.
 */
function stemToken(token: string): string {
  if (token.length > 4 && token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(TOKEN_SPLIT)) {
    if (raw.length < 3 || STOPWORDS.has(raw)) {
      continue;
    }
    // A bare number is a term only when it is a 3-digit status code.
    if (/^\d+$/.test(raw) && raw.length !== 3) {
      continue;
    }
    out.push(stemToken(raw));
  }
  return out;
}

/** Technical entities: acronyms, identifiers with digits, known protocols. */
export function entitiesOf(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.split(/[^A-Za-z0-9_.-]+/)) {
    const value = raw.trim();
    if (value.length < 2) {
      continue;
    }
    if (/^[A-Z]{2,}[A-Z0-9_-]*$/.test(value)) {
      out.add(canonicalEntity(value));
      continue;
    }
    if (/\d/.test(value) && /[a-z]/i.test(value)) {
      out.add(canonicalEntity(value));
      continue;
    }
    if (TECH_TERMS.has(value.toLowerCase()) || PLURAL_TECH_TERMS.has(value.toLowerCase())) {
      out.add(canonicalEntity(value));
      continue;
    }
    if (/^\d{3}$/.test(value)) {
      out.add(value);
    }
  }
  return [...out];
}

/** Convert a parsed section tree into a discovery document. */
export function discoveryDocumentFrom(
  sourceId: string,
  kind: DiscoveryDocument["kind"],
  title: string,
  document: SectionDocument,
): DiscoveryDocument {
  return {
    sourceId,
    kind,
    title,
    sections: document.sections.map((section) => ({
      sectionId: section.sectionId,
      headingPath: [...section.headingPath],
      blocks: section.blocks.map((block) => ({ blockHash: block.blockHash, text: block.text })),
    })),
  };
}

function documentText(document: DiscoveryDocument): string {
  const parts = [document.title];
  for (const section of document.sections) {
    parts.push(section.headingPath.join(" "));
    for (const block of section.blocks) {
      parts.push(block.text);
    }
  }
  return parts.join("\n");
}

function queryText(query: DiscoveryQuery): string {
  const parts = [query.title, query.text];
  for (const section of query.sections ?? []) {
    parts.push(section.headingPath.join(" "));
    for (const block of section.blocks) {
      parts.push(block.text);
    }
  }
  return parts.join("\n");
}

function idf(term: string, documents: DiscoveryDocument[]): number {
  let df = 0;
  for (const document of documents) {
    if (tokenize(documentText(document)).includes(term)) {
      df += 1;
    }
  }
  return Math.log(1 + documents.length / (1 + df));
}

function evidenceFor(
  document: DiscoveryDocument,
  terms: readonly string[],
  limit: number,
): DiscoveryEvidence[] {
  const out: DiscoveryEvidence[] = [];
  const seen = new Set<string>();
  for (const term of terms) {
    for (const section of document.sections) {
      const block = section.blocks.find((item) => tokenize(item.text).includes(term));
      if (block === undefined) {
        continue;
      }
      const key = `${document.sourceId}#${block.blockHash}`;
      if (seen.has(key)) {
        break;
      }
      seen.add(key);
      out.push({
        sourceId: document.sourceId,
        blockHash: block.blockHash,
        headingPath: [...section.headingPath],
      });
      break;
    }
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}

/**
 * Score every candidate against the query. A candidate below both thresholds
 * is not returned at all: a weak lead is noise, not context.
 *
 * Default threshold 0.30 (live E2E, CI-4 demo): a short issue summary has
 * few query terms, so a page that matches 3 technical terms including the
 * shared protocol entity scores ~0.31 and is a real lead, not noise. The
 * matched-term floor (2) still rejects coincidental single-term overlaps.
 */
export function discover(
  query: DiscoveryQuery,
  candidates: readonly DiscoveryDocument[],
  options: DiscoveryOptions = {},
): DiscoveryMatch[] {
  const minScore = options.minScore ?? 0.3;
  const minMatchedTerms = options.minMatchedTerms ?? 2;
  const maxResults = options.maxResults ?? 5;
  const excluded = options.excludeSourceIds ?? new Set<string>();

  const pool = candidates.filter(
    (candidate) => candidate.sourceId !== query.issueKey && !excluded.has(candidate.sourceId),
  );
  if (pool.length === 0) {
    return [];
  }

  const queryTerms = [...new Set(tokenize(queryText(query)))];
  const queryEntities = new Set(entitiesOf(queryText(query)));
  const totalIdf = queryTerms.reduce((sum, term) => sum + idf(term, pool), 0);
  if (queryTerms.length === 0 || totalIdf <= 0) {
    return [];
  }

  // Ephemeral in-memory MiniSearch index built ONLY from the already-verified,
  // non-excluded candidate pool returned by `asUser()`.
  interface IndexedCandidate {
    id: string;
    title: string;
    headings: string;
    blocks: string;
  }
  const byId = new Map<string, DiscoveryDocument>();
  const indexed: IndexedCandidate[] = [];
  for (const candidate of pool) {
    byId.set(candidate.sourceId, candidate);
    indexed.push({
      id: candidate.sourceId,
      title: candidate.title,
      headings: candidate.sections.map((s) => s.headingPath.join(" ")).join("\n"),
      blocks: candidate.sections.flatMap((s) => s.blocks.map((b) => b.text)).join("\n"),
    });
  }

  const miniSearch = new MiniSearch<IndexedCandidate>({
    fields: ["title", "headings", "blocks"],
    storeFields: ["title"],
    tokenize: (text) => tokenize(text),
    processTerm: (term) => term,
  });
  miniSearch.addAll(indexed);

  const fuzzy =
    options.fuzzy !== undefined
      ? options.fuzzy
      : (term: string) => (term.length >= 5 ? 0.2 : false);

  const hits = miniSearch.search(queryText(query), {
    boost: { title: 2.0, headings: 1.5, blocks: 1.0 },
    fuzzy,
    prefix: false,
    combineWith: "OR",
  });

  const matches: DiscoveryMatch[] = [];
  for (const hit of hits) {
    const candidate = byId.get(String(hit.id));
    if (candidate === undefined) {
      continue;
    }
    const matchedDocTerms = [...new Set(Object.keys(hit.match))];
    const matchedTerms = [...new Set([...matchedDocTerms, ...hit.terms])];
    if (matchedTerms.length < minMatchedTerms) {
      continue;
    }
    const coverageTerms = queryTerms.filter(
      (term) => hit.terms.includes(term) || matchedDocTerms.includes(term),
    );
    const coverage =
      coverageTerms.reduce((sum, term) => sum + idf(term, pool), 0) / totalIdf;
    const text = documentText(candidate);
    const docEntities = new Set(entitiesOf(text));
    const sharedEntities = [...queryEntities].filter((entity) => docEntities.has(entity));
    const entityOverlap =
      queryEntities.size === 0 ? 0 : sharedEntities.length / queryEntities.size;
    const bm25Norm = hit.score / (hit.score + 2.5);
    const score =
      Math.round((0.5 * bm25Norm + 0.3 * coverage + 0.2 * entityOverlap) * 1000) / 1000;
    if (score < minScore) {
      continue;
    }
    const ranked = [...matchedDocTerms].sort((a, b) => idf(b, pool) - idf(a, pool));
    matches.push({
      sourceId: candidate.sourceId,
      kind: candidate.kind,
      title: candidate.title,
      score,
      matchedTerms: ranked.slice(0, 8),
      evidence: evidenceFor(candidate, ranked, 5),
      evidenceClass: "suggested_discovery",
    });
  }

  return matches
    .sort((a, b) => b.score - a.score || (a.sourceId < b.sourceId ? -1 : 1))
    .slice(0, maxResults);
}

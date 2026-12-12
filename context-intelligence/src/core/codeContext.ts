/**
 * P1: code context bridge.
 *
 * Ingests a compact index of modules and symbols (exported from Graphify, or
 * any component metadata) and links it to Confluence requirements and Jira
 * tasks by deterministic term and path matching.
 *
 * Rules:
 * - A path that is not in the index is never returned.
 * - Matching is explainable: every match lists the terms it matched.
 * - No LLM, no network, no invented file.
 */

import { tokenize } from "./discovery";

export interface CodeModule {
  /** Repository-relative path, forward slashes, no `..`. */
  path: string;
  /** Exported symbols or component names. */
  symbols: string[];
  /** Optional one-line description from the index. */
  description?: string;
}

export interface CodeIndex {
  project: string | null;
  generatedAt: string | null;
  modules: CodeModule[];
}

export interface CodeMatch {
  path: string;
  /** Higher is a stronger match. Deterministic, term count based. */
  score: number;
  matchedTerms: string[];
  symbols: string[];
  description?: string;
}

export interface CodeIndexParse {
  index: CodeIndex;
  /** Entries removed because the shape was invalid or duplicated. */
  dropped: number;
}

export const MAX_CODE_MODULES = 5_000;
export const MAX_SYMBOLS_PER_MODULE = 200;
const MAX_PATH = 400;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Relative, forward-slash, no traversal. Returns null when invalid. */
export function normaliseModulePath(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const value = raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (value.length === 0 || value.length > MAX_PATH) {
    return null;
  }
  if (value.startsWith("/") || /^[A-Za-z]:/.test(value)) {
    return null;
  }
  const parts = value.split("/");
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) {
    return null;
  }
  return value;
}

function symbolsOf(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") {
      continue;
    }
    const value = item.trim();
    if (value.length === 0 || value.length > 120 || seen.has(value)) {
      continue;
    }
    seen.add(value);
    out.push(value);
    if (out.length >= MAX_SYMBOLS_PER_MODULE) {
      break;
    }
  }
  return out;
}

/**
 * Accept two shapes:
 * - the compact export: `{ modules: [{ path, symbols, description? }] }`;
 * - a Graphify graph: `{ nodes: [{ id, label, source_file }] }`, grouped by
 *   `source_file` with each `label` as a symbol.
 * Anything else is dropped and counted, never guessed.
 */
export function parseCodeIndex(raw: unknown): CodeIndexParse {
  const record = isRecord(raw) ? raw : {};
  const project = typeof record["project"] === "string" ? record["project"] : null;
  const generatedAt = typeof record["generatedAt"] === "string" ? record["generatedAt"] : null;

  const byPath = new Map<string, CodeModule>();
  let dropped = 0;

  const add = (pathRaw: unknown, symbols: string[], description: unknown): void => {
    const path = normaliseModulePath(pathRaw);
    if (path === null) {
      dropped += 1;
      return;
    }
    const existing = byPath.get(path);
    if (existing !== undefined) {
      const merged = new Set([...existing.symbols, ...symbols]);
      byPath.set(path, {
        path,
        symbols: [...merged].slice(0, MAX_SYMBOLS_PER_MODULE),
        ...(existing.description !== undefined
          ? { description: existing.description }
          : typeof description === "string" && description.trim().length > 0
            ? { description: description.trim().slice(0, 240) }
            : {}),
      });
      return;
    }
    byPath.set(path, {
      path,
      symbols,
      ...(typeof description === "string" && description.trim().length > 0
        ? { description: description.trim().slice(0, 240) }
        : {}),
    });
  };

  if (Array.isArray(record["modules"])) {
    for (const item of record["modules"]) {
      if (!isRecord(item)) {
        dropped += 1;
        continue;
      }
      const path = item["path"] ?? item["file"] ?? item["sourceFile"];
      const symbols = symbolsOf(item["symbols"] ?? item["exports"] ?? item["components"]);
      add(path, symbols, item["description"]);
    }
  } else if (Array.isArray(record["nodes"])) {
    const grouped = new Map<string, { symbols: string[]; description?: string }>();
    for (const item of record["nodes"]) {
      if (!isRecord(item)) {
        dropped += 1;
        continue;
      }
      const path = normaliseModulePath(item["source_file"] ?? item["sourceFile"] ?? item["path"]);
      if (path === null) {
        dropped += 1;
        continue;
      }
      const label = item["label"] ?? item["name"] ?? item["id"];
      const entry = grouped.get(path) ?? { symbols: [] };
      if (typeof label === "string" && label.trim().length > 0) {
        entry.symbols.push(label.trim());
      }
      if (entry.description === undefined && typeof item["description"] === "string") {
        entry.description = item["description"];
      }
      grouped.set(path, entry);
    }
    for (const [path, entry] of grouped) {
      add(path, entry.symbols, entry.description);
    }
  } else {
    dropped += 1;
  }

  const modules = [...byPath.values()]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, MAX_CODE_MODULES);
  return { index: { project, generatedAt, modules }, dropped };
}

/** Terms from the requirement or task text, plus the paths they name. */
export function codeTerms(texts: readonly string[]): string[] {
  const out = new Set<string>();
  for (const text of texts) {
    for (const term of tokenize(text)) {
      if (term.length > 40) {
        continue;
      }
      out.add(term);
      if (out.size >= 60) {
        return [...out];
      }
    }
  }
  return [...out];
}

function pathContains(path: string, term: string): boolean {
  const lower = path.toLowerCase();
  return lower.includes(term) || lower.split(/[/._-]+/).some((part) => part === term);
}

function symbolMatches(symbol: string, term: string): boolean {
  const lower = symbol.toLowerCase();
  if (lower === term) {
    return true;
  }
  // `readReferencedPages` should match `referenced`.
  return lower.split(/[^a-z0-9]+/i).some((part) => part.length >= 3 && part === term);
}

/**
 * Deterministic link between requirement text and indexed modules.
 * Only modules in the index are returned. A no-match term adds nothing.
 */
export function relatedCodeModules(
  index: CodeIndex,
  texts: readonly string[],
  options: { maxResults?: number } = {},
): CodeMatch[] {
  const maxResults = Math.min(Math.max(options.maxResults ?? 8, 1), 50);
  const terms = codeTerms(texts);
  if (terms.length === 0 || index.modules.length === 0) {
    return [];
  }
  const matches: CodeMatch[] = [];
  for (const module of index.modules) {
    const matched = new Set<string>();
    const symbols = new Set<string>();
    for (const term of terms) {
      if (pathContains(module.path, term)) {
        matched.add(term);
      }
      for (const symbol of module.symbols) {
        if (symbolMatches(symbol, term)) {
          matched.add(term);
          symbols.add(symbol);
        }
      }
    }
    if (matched.size === 0) {
      continue;
    }
    matches.push({
      path: module.path,
      score: matched.size,
      matchedTerms: [...matched].sort(),
      symbols: [...symbols].sort().slice(0, 6),
      ...(module.description === undefined ? {} : { description: module.description }),
    });
  }
  matches.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1));
  return matches.slice(0, maxResults);
}

export const EMPTY_CODE_INDEX: CodeIndex = { project: null, generatedAt: null, modules: [] };

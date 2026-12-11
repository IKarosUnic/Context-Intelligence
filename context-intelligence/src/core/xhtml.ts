/**
 * Confluence storage format (XHTML) to text.
 *
 * Untrusted markup. Tags are stripped, entities decoded, block boundaries kept
 * as new lines, and the input is bounded. Nothing is executed or interpreted.
 */

const MAX_INPUT = 200_000;

const BLOCK_TAGS = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr", "div", "blockquote",
  "pre", "table", "ul", "ol", "br", "hr", "ac:structured-macro", "ac:rich-text-body",
]);

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    const named = ENTITIES[body.toLowerCase()];
    return named === undefined ? match : named;
  });
}

/** Plain text of storage-format HTML, one line per block. */
export function xhtmlToText(html: string): string {
  const bounded = html.length > MAX_INPUT ? html.slice(0, MAX_INPUT) : html;

  const withoutScript = bounded
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  const withBreaks = withoutScript.replace(/<\/?([a-zA-Z][\w:-]*)\b[^>]*>/g, (_m, rawTag: string) => {
    const tag = rawTag.toLowerCase();
    return BLOCK_TAGS.has(tag) ? "\n" : " ";
  });

  return decodeEntities(withBreaks)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/** Absolute wiki URLs inside storage-format HTML. */
export function xhtmlLinks(html: string): string[] {
  const bounded = html.length > MAX_INPUT ? html.slice(0, MAX_INPUT) : html;
  const hrefs: string[] = [];
  const pattern = /href\s*=\s*"([^"]+)"/gi;
  let match = pattern.exec(bounded);
  while (match !== null && hrefs.length < 200) {
    if (match[1]) {
      hrefs.push(decodeEntities(match[1]));
    }
    match = pattern.exec(bounded);
  }
  return hrefs;
}

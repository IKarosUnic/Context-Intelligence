/**
 * Injected side effects. Rules and versioning take these as inputs, so a test
 * can move the clock or fix ids and prove the result does not change (test S8).
 */

export interface Clock {
  nowIso(): string;
}

export interface IdFactory {
  next(prefix: string): string;
}

export const systemClock: Clock = {
  nowIso: () => new Date().toISOString(),
};

/** Ids are opaque; a prefix keeps storage keys readable. */
export const uuidIds: IdFactory = {
  next: (prefix: string) => `${prefix}:${crypto.randomUUID()}`,
};

/** Deterministic ids for tests. Never used in production code paths. */
export function sequentialIds(start = 1): IdFactory {
  let n = start;
  return {
    next: (prefix: string) => {
      const id = `${prefix}:${String(n).padStart(4, "0")}`;
      n += 1;
      return id;
    },
  };
}

export function fixedClock(iso: string): Clock {
  return { nowIso: () => iso };
}

/** Milliseconds between two ISO timestamps, or null if either is unparsable. */
export function millisBetween(fromIso: string, toIso: string): number | null {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (Number.isNaN(from) || Number.isNaN(to)) {
    return null;
  }
  return to - from;
}

export function isIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value));
}

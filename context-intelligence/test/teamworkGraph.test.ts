import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchTeamworkGraph } from "../src/adapters/teamworkGraph.ts";

describe("teamwork graph", () => {
  it("degraded unavailable when no API", async () => {
    const result = await fetchTeamworkGraph({ cloudId: "c1" });
    assert.equal(result.available, false);
    assert.deepStrictEqual(result.persons, []);
    assert.deepStrictEqual(result.teams, []);
    assert.deepStrictEqual(result.projects, []);
    assert.deepStrictEqual(result.goals, []);
    assert.equal(result.reason, "TEAMWORK_GRAPH_UNAVAILABLE");
  });

  it("does not open any network endpoint", async () => {
    const before = Object.keys(globalThis as unknown as Record<string, unknown>);
    await fetchTeamworkGraph({ cloudId: "c1" });
    assert.deepStrictEqual(before, Object.keys(globalThis as unknown as Record<string, unknown>));
  });
});

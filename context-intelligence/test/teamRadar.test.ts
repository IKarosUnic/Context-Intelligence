import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyTeamRadar, type TeamRadarTask } from "../src/core/teamRadar.ts";

const NOW = "2026-12-12T12:00:00.000Z";
const tasks: TeamRadarTask[] = [
  { issueKey: "PROJ-1", projectKey: "PROJ", parentKey: null, assigneeAccountId: "acc1", statusName: "Done", statusCategory: "done", startedAt: "2026-12-01T00:00.000Z", updatedAt: NOW, title: "Done task" },
  { issueKey: "PROJ-2", projectKey: "PROJ", parentKey: null, assigneeAccountId: "acc1", statusName: "In Progress", statusCategory: "indeterminate", startedAt: "2026-12-05T00:00.000Z", updatedAt: NOW, title: "At risk task" },
  { issueKey: "PROJ-3", projectKey: "PROJ", parentKey: null, assigneeAccountId: "acc2", statusName: "To Do", statusCategory: "indeterminate", startedAt: "2026-12-10T00:00.000Z", updatedAt: NOW, title: "New task" },
];

const edges = [
  { id: "e1", cloudId: "c1", fromId: "work:PROJ-3", toId: "work:PROJ-2", type: "dependsOn", evidenceSourceId: "jira:PROJ-3", validFrom: NOW, firstSeenAt: NOW, lastSeenAt: NOW },
  { id: "e2", cloudId: "c1", fromId: "work:PROJ-2", toId: "work:PROJ-1", type: "dependsOn", evidenceSourceId: "jira:PROJ-2", validFrom: NOW, firstSeenAt: NOW, lastSeenAt: NOW },
];

describe("team radar", () => {
  it("computes project slots, at-risk and bottleneck", () => {
    const result = applyTeamRadar({
      checkedAt: NOW,
      tasks,
      edges,
      activeDriftGaps: [],
      activeRequirementGaps: [],
      contradictions: [],
      suppressedCount: 0,
      truncatedEdges: false,
    }, "tech-lead");
    assert.equal(result.projects.length, 1);
    const proj = result.projects[0]!;
    assert.equal(proj.projectKey, "PROJ");
    assert.equal(proj.readyCount, 1);
    assert.equal(proj.atRiskCount, 2);
    assert.ok(result.persons.length >= 2);
  });

  it("propagates suppressedCount to summary", () => {
    const result = applyTeamRadar({ checkedAt: NOW, tasks: [], edges: [], activeDriftGaps: [], activeRequirementGaps: [], contradictions: [], suppressedCount: 4, truncatedEdges: false }, null);
    assert.equal(result.suppressedCount, 4);
    assert.ok(result.suppressedCount > 0);
  });

  it("marks busy people with downstream pressure", () => {
    const result = applyTeamRadar({ checkedAt: NOW, tasks, edges, activeDriftGaps: [], activeRequirementGaps: [], contradictions: [], suppressedCount: 0, truncatedEdges: false }, null);
    const busy = result.persons.filter(p => p.downstreamCount >= 2 || p.driftedCount >= 1 || p.assignedCount >= 3);
    assert.ok(busy.length >= 1);
    const bottleneck = result.projects[0]?.bottleneck;
    if (bottleneck) {
      assert.equal(typeof bottleneck.accountId, "string");
      assert.ok(bottleneck.downstreamCount >= 2);
    }
  });
});

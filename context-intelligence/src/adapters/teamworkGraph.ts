/** P2: Teamwork Graph adapter with graceful degradation. */

export interface TeamworkGraphOutcome {
  available: boolean;
  persons: Array<{ accountId: string; displayName: string }>;
  teams: Array<{ id: string; name: string; memberAccountIds: string[] }>;
  projects: Array<{ key: string; name: string }>;
  goals: Array<{ id: string; title: string; status: string }>;
  reason?: string;
}

export async function fetchTeamworkGraph(context: { cloudId?: string; accountId?: string }): Promise<TeamworkGraphOutcome> {
  return {
    available: false,
    persons: [],
    teams: [],
    projects: [],
    goals: [],
    reason: "TEAMWORK_GRAPH_UNAVAILABLE",
  };
}

/**
 * Forge resolver (Task 1).
 *
 * Thin adapter: @forge/resolver wiring + a permission-aware Jira read.
 * All response-shaping logic lives in src/shared/status.ts so it stays
 * testable without the Forge runtime.
 *
 * Permission model (Phase 0 constraint 2):
 * - The issue read uses `api.asUser()` — the current user's permissions.
 *   The app never falls back to asApp() to read issue content for a user.
 * - No Confluence or cross-product call is made in Task 1, and no
 *   cross-product permission is assumed.
 */
import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import {
  buildHealthResponse,
  sanitizeIdentityMode,
  sanitizeIssueKey,
  sanitizeSurface,
  type HealthResponse,
} from "../shared/status";

interface ResolverRequest {
  payload?: Record<string, unknown>;
  context?: {
    extension?: {
      issue?: { key?: unknown };
    };
  };
}

/**
 * Confirm (as the current user) whether the issue is readable.
 * Returns true/false when checked, null when there is nothing to check.
 * Any API error is treated as "not readable as this user" (false) rather
 * than leaking an app-level read.
 */
async function checkIssueReadableAsUser(issueKey: string): Promise<boolean> {
  try {
    const response = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}`, {
        headers: { Accept: "application/json" },
      });
    return response.ok;
  } catch {
    return false;
  }
}

export function registerHealth(resolver: Resolver): void {
  resolver.define("getHealth", async (req: ResolverRequest): Promise<HealthResponse> => {
    const payload = req.payload ?? {};
    const surface = sanitizeSurface(payload["surface"]);
    const fromContext = req.context?.extension?.issue?.key;
    const issueKey =
      sanitizeIssueKey(payload["issueKey"]) ?? sanitizeIssueKey(fromContext);

    let jiraReadable: boolean | null = null;
    if (surface === "issuePanel" && issueKey) {
      jiraReadable = await checkIssueReadableAsUser(issueKey);
    }

    return buildHealthResponse(
      {
        surface,
        ...(issueKey ? { issueKey } : {}),
        identityMode: sanitizeIdentityMode(payload["identityMode"] ?? "asUser"),
        nowIso: new Date().toISOString(),
      },
      jiraReadable,
    );
  });
}

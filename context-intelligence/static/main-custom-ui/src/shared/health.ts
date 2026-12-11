/**
 * Browser-side copy of the Task 1 health contract.
 *
 * The backend (src/shared/status.ts) owns response shaping. This file only
 * declares the TypeScript types and a tolerant parser so the UI renders
 * evidence it actually received, and shows a clear error state otherwise.
 * No business logic lives in the frontend.
 */
import { invoke } from "@forge/bridge";

export type Surface = "issuePanel" | "globalPage";
export type IdentityMode = "asUser" | "asApp" | "unknown";

export interface HealthResponse {
  app: string;
  phase: string;
  status: "operational";
  surface: Surface;
  issueKey: string | null;
  identityMode: IdentityMode;
  jiraReadable: boolean | null;
  checkedAt: string;
  message: string;
}

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v["app"] === "string" &&
    typeof v["phase"] === "string" &&
    v["status"] === "operational" &&
    (v["surface"] === "issuePanel" || v["surface"] === "globalPage") &&
    (typeof v["issueKey"] === "string" || v["issueKey"] === null) &&
    (v["identityMode"] === "asUser" ||
      v["identityMode"] === "asApp" ||
      v["identityMode"] === "unknown") &&
    (typeof v["jiraReadable"] === "boolean" || v["jiraReadable"] === null) &&
    typeof v["checkedAt"] === "string" &&
    typeof v["message"] === "string"
  );
}

/**
 * Call the backend resolver. Throws with a plain message on any failure so
 * the UI can show an honest error state instead of a fake success.
 */
export async function fetchHealth(surface: Surface): Promise<HealthResponse> {
  const result: unknown = await invoke("getHealth", { surface });
  if (!isHealthResponse(result)) {
    throw new Error("The backend returned an unexpected response.");
  }
  return result;
}

/** Short human label for the tri-state readability check. */
export function readableLabel(jiraReadable: boolean | null): string {
  if (jiraReadable === true) {
    return "Yes — readable as the current user";
  }
  if (jiraReadable === false) {
    return "No — not readable as the current user";
  }
  return "Not checked on this surface";
}

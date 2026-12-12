/**
 * Rovo action / MCP tool entry point (L3).
 *
 * The manifest exposes four read-only actions. This handler is the only door:
 * it validates the installation, performs one real `asUser` read, then runs the
 * pure tool. A failed user read means the new permission state is unknown, so
 * the tool does not run at all.
 *
 * No write path exists in this file, and none of the tools it calls has one.
 */

import api, { route } from "@forge/api";
import { cloudIdFromContext } from "../core/events";
import { createRovoToolkit, type RovoInvocationOutcome } from "../rovo/mcp";

/**
 * Real user-identity read. Forge throws or returns a non-ok status when the
 * call is not made as a user, or when the user lost access.
 */
async function asUserReadOk(): Promise<boolean> {
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/myself`);
    return response.ok === true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

/**
 * Accept both shapes the platform may use: the action key in
 * `payload.context.moduleKey` (the documented Forge shape), or tool fields at
 * the top level / under `parameters` with the context in the second handler
 * argument.
 */
export async function handleRovoAction(
  payload: unknown,
  context?: unknown,
): Promise<RovoInvocationOutcome> {
  const outer = isRecord(payload) ? payload : {};
  const parameters = isRecord(outer.parameters) ? outer.parameters : outer;
  const payloadContext = isRecord(outer.context) ? outer.context : {};
  const handlerContext = isRecord(context) ? context : {};

  const cloudId =
    cloudIdFromContext(handlerContext.cloudId) ??
    cloudIdFromContext(payloadContext.cloudId) ??
    cloudIdFromContext(handlerContext.installContext) ??
    cloudIdFromContext(payloadContext.installContext);

  if (cloudId === null) {
    return { ok: false, tool: null, reason: "NO_INSTALL_CONTEXT" };
  }

  const tool =
    typeof payloadContext.moduleKey === "string"
      ? payloadContext.moduleKey
      : typeof handlerContext.moduleKey === "string"
        ? handlerContext.moduleKey
        : typeof parameters.name === "string"
          ? parameters.name
          : typeof parameters.tool === "string"
            ? parameters.tool
            : "";
  const args = isRecord(parameters.arguments)
    ? parameters.arguments
    : isRecord(parameters.payload)
      ? parameters.payload
      : {};

  const accountId =
    typeof handlerContext.accountId === "string"
      ? handlerContext.accountId
      : typeof payloadContext.accountId === "string"
        ? payloadContext.accountId
        : undefined;

  const toolkit = createRovoToolkit({ asUserCheck: asUserReadOk, allowedCloudId: cloudId });
  return toolkit.invoke(tool, args, {
    cloudId,
    ...(accountId === undefined ? {} : { accountId }),
  });
}

/** Manifest handler: never throws, always returns a coded result. */
export const handler = async (
  payload: unknown,
  context?: unknown,
): Promise<RovoInvocationOutcome> => {
  try {
    return await handleRovoAction(payload, context);
  } catch {
    return { ok: false, tool: null, reason: "TOOL_FAILED" };
  }
};

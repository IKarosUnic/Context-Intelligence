/**
 * P3: Pure Pre-PR Brief generator.
 *
 * Zero imports from `adapters`, `rovo`, `intelligence`, or `@forge/*`.
 * Only renders verified evidence and code matches supplied by the caller;
 * suppressed/restricted sources are counted neutrally with no leaked metadata.
 */

export interface PrBriefRequirement {
  label: string;
  evidenceIds: string[];
  changeKind?: string;
}

export interface PrBriefContradiction {
  subject: string;
  sourceA: string;
  sourceB: string;
  reason?: string;
}

export interface PrBriefCodeModule {
  path: string;
  symbols?: string[];
  matchedTerms?: string[];
}

export interface PrBriefInput {
  issueKey: string;
  summary?: string | null;
  checkedAt: string;
  role?: string;
  familiarity?: string;
  requirements: PrBriefRequirement[];
  temporalDrift?: string[];
  contradictions?: PrBriefContradiction[];
  codeMatches?: PrBriefCodeModule[];
  suppressedCount?: number;
}

function resolveRoleChecklist(role: string | undefined, familiarity: string | undefined): {
  label: string;
  items: string[];
} {
  if (familiarity === "onboarding") {
    return {
      label: "Junior / Onboarding",
      items: [
        "Confirm I read every cited `sourceId#blockHash` requirement block before merging.",
        "Walk through the related code entry points listed above with a reviewer.",
        "Verify unit tests cover the exact changed behavior.",
      ],
    };
  }
  switch (role) {
    case "qa":
      return {
        label: "QA",
        items: [
          "Verify acceptance criteria match the latest normative spec blocks.",
          "Re-test affected paths for any open temporal drift or contradiction warning.",
          "Record regression check results against the linked Jira issue.",
        ],
      };
    case "tech-lead":
      return {
        label: "Tech Lead",
        items: [
          "Confirm architectural/ADR alignment and assign owners for open contradictions.",
          "Verify blast-radius downstream work items are notified before merge.",
          "Confirm no restricted/unverified source assumptions leaked into implementation.",
        ],
      };
    case "pm":
      return {
        label: "PM",
        items: [
          "Confirm user-visible scope matches the latest verified requirements.",
          "Resolve or defer any open normative contradiction before release.",
          "Approve release readiness note with linked evidence.",
        ],
      };
    case "developer":
    default:
      return {
        label: "Senior",
        items: [
          "Verify diff satisfies every cited requirement block with minimal surface change.",
          "Confirm tests, typecheck, and build pass locally and in CI.",
          "Ensure open drift/contradiction warnings are addressed or tracked.",
        ],
      };
  }
}

export function generatePrBrief(input: PrBriefInput): string {
  const issueKey = input.issueKey.trim().toUpperCase() || "ISSUE";
  const title = input.summary ? `${issueKey} — ${input.summary}` : issueKey;
  const roleInfo = resolveRoleChecklist(input.role, input.familiarity);
  const lines: string[] = [];

  lines.push(`## Pre-PR Context Brief: ${title}`);
  lines.push(`_Checked: ${input.checkedAt} · Role: ${roleInfo.label}_`);
  lines.push("");

  lines.push("### Verified Requirements & Changes");
  if (input.requirements.length === 0) {
    lines.push("- No verified requirement changes recorded in this check.");
  } else {
    for (const req of input.requirements.slice(0, 15)) {
      const kind = req.changeKind ? ` (\`${req.changeKind}\`)` : "";
      const evidence =
        req.evidenceIds.length > 0
          ? req.evidenceIds.map((id) => `\`${id}\``).join(", ")
          : "none recorded";
      lines.push(`- **${req.label}**${kind} — Evidence: ${evidence}`);
    }
  }
  lines.push("");

  const drifts = input.temporalDrift ?? [];
  const contradictions = input.contradictions ?? [];
  lines.push("### Open Warnings (Drift / Contradictions)");
  if (drifts.length === 0 && contradictions.length === 0) {
    lines.push("- None detected among verified sources.");
  } else {
    for (const d of drifts.slice(0, 10)) {
      lines.push(`- **Temporal Drift:** \`${d}\` changed after work started.`);
    }
    for (const c of contradictions.slice(0, 10)) {
      const reason = c.reason ? ` — ${c.reason}` : "";
      lines.push(
        `- **Contradiction (${c.subject}):** \`${c.sourceA}\` vs \`${c.sourceB}\`${reason}`,
      );
    }
  }
  if ((input.suppressedCount ?? 0) > 0) {
    lines.push(
      `- **Restricted sources:** ${input.suppressedCount} linked item(s) could not be read under \`asUser()\` (no metadata disclosed).`,
    );
  }
  lines.push("");

  lines.push("### Related Code Modules (Graphify)");
  const modules = input.codeMatches ?? [];
  if (modules.length === 0) {
    lines.push("- No indexed code modules matched this issue.");
  } else {
    for (const mod of modules.slice(0, 10)) {
      const symbols =
        mod.symbols && mod.symbols.length > 0 ? ` — symbols: ${mod.symbols.slice(0, 5).map((s) => `\`${s}\``).join(", ")}` : "";
      lines.push(`- \`${mod.path}\`${symbols}`);
    }
  }
  lines.push("");

  lines.push(`### Verification Checklist (${roleInfo.label})`);
  for (const item of roleInfo.items) {
    lines.push(`- [ ] ${item}`);
  }

  return lines.join("\n");
}

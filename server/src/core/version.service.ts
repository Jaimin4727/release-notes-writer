import { SEMVER_RE } from "../types.js";
import type { BumpType, SuggestVersionInput, VersionSuggestion } from "../types.js";
import { PluginError } from "../errors.js";

/**
 * Deterministic semver bump suggestion. Rule: any breaking change → major;
 * else any `feat` → minor; else patch. The numeric core is bumped mechanically
 * and any prerelease/build metadata on the current version is dropped, since a
 * released bump always lands on a clean `X.Y.Z`.
 */

interface SemverParts {
  major: number;
  minor: number;
  patch: number;
}

function parseSemverCore(version: string): SemverParts {
  const m = SEMVER_RE.exec(version);
  if (!m) {
    // Should be unreachable — the schema validated it — but never trust input.
    throw new PluginError("VALIDATION_ERROR", `Invalid semver: "${version}".`);
  }
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
  };
}

function bump(parts: SemverParts, kind: BumpType): string {
  switch (kind) {
    case "major":
      return `${parts.major + 1}.0.0`;
    case "minor":
      return `${parts.major}.${parts.minor + 1}.0`;
    case "patch":
      return `${parts.major}.${parts.minor}.${parts.patch + 1}`;
  }
}

export function suggestVersion(input: SuggestVersionInput): VersionSuggestion {
  const parts = parseSemverCore(input.currentVersion);

  const hasBreaking = input.entries.some((e) => e.breaking);
  const hasFeat = input.entries.some((e) => e.type === "feat");

  let bumpType: BumpType;
  let reason: string;
  if (hasBreaking) {
    bumpType = "major";
    reason = "At least one breaking change — major bump.";
  } else if (hasFeat) {
    bumpType = "minor";
    reason = "At least one new feature and no breaking changes — minor bump.";
  } else {
    bumpType = "patch";
    reason = "No features or breaking changes — patch bump.";
  }

  return {
    nextVersion: bump(parts, bumpType),
    bumpType,
    reason,
  };
}

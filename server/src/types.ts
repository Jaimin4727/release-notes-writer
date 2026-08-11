import { z } from "zod";

/**
 * Zod schemas (validated at the MCP boundary) plus the inferred types and
 * plain output interfaces shared across the server. Every schema that crosses
 * the tool boundary carries hard size caps so a hostile payload cannot exhaust
 * memory before the deterministic core ever runs (§S item 1).
 */

// ---- Hard input bounds (DoS / memory-exhaustion guards) --------------------

export const MAX_COMMITS = 5_000;
export const MAX_MESSAGE_LEN = 50_000;
export const MAX_HASH_LEN = 100;
export const MAX_TOTAL_INPUT_BYTES = 5_000_000;
export const MAX_REPO_URL_LEN = 2_048;
export const MAX_VERSION_LEN = 256;
export const MAX_RELEASES = 500;
export const MAX_RELEASE_PAYLOAD_BYTES = 2_000_000;

// ---- Primitive schemas -----------------------------------------------------

/** Conventional-commit types we recognize; anything else becomes "other". */
export const KNOWN_COMMIT_TYPES = [
  "feat",
  "fix",
  "chore",
  "docs",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "style",
  "revert",
] as const;

export const EntryTypeSchema = z.enum([...KNOWN_COMMIT_TYPES, "other"]);
export type EntryType = z.infer<typeof EntryTypeSchema>;

// SemVer 2.0.0 core + optional prerelease/build. Anchored, single quantifiers
// only (no nested repetition) — linear-time, ReDoS-safe (§S item 4).
export const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export const SemverSchema = z
  .string()
  .max(MAX_VERSION_LEN)
  .regex(SEMVER_RE, "must be a valid semver string like 1.2.3");
export type Semver = z.infer<typeof SemverSchema>;

// Calendar date YYYY-MM-DD. Real-date correctness is checked in the service.
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const IsoDateSchema = z.string().regex(ISO_DATE_RE, "date must be ISO YYYY-MM-DD");

// ---- Commit input ----------------------------------------------------------

export const CommitInputSchema = z.object({
  hash: z.string().max(MAX_HASH_LEN).default(""),
  message: z.string().min(1, "commit message is required").max(MAX_MESSAGE_LEN),
  prNumber: z.number().int().gte(0).lte(1_000_000_000).optional(),
});
export type CommitInput = z.infer<typeof CommitInputSchema>;

export const ParseCommitsInputSchema = z.object({
  commits: z.array(CommitInputSchema).max(MAX_COMMITS, `at most ${MAX_COMMITS} commits per call`),
});
export type ParseCommitsInput = z.infer<typeof ParseCommitsInputSchema>;

// ---- Parsed entry (core output; also accepted back as tool input) ----------

export const ParsedEntrySchema = z.object({
  type: EntryTypeSchema,
  scope: z.string().max(200).optional(),
  subject: z.string().max(MAX_MESSAGE_LEN),
  body: z.string().max(MAX_MESSAGE_LEN).optional(),
  breaking: z.boolean(),
  breakingDescription: z.string().max(MAX_MESSAGE_LEN).optional(),
  prNumber: z.number().int().gte(0).optional(),
  hash: z.string().max(MAX_HASH_LEN),
});
export type ParsedEntry = z.infer<typeof ParsedEntrySchema>;

export interface ParseCommitsResult {
  entries: ParsedEntry[];
  warnings: string[];
}

// ---- suggest_version -------------------------------------------------------

export const BUMP_TYPES = ["major", "minor", "patch"] as const;
export type BumpType = (typeof BUMP_TYPES)[number];

export const SuggestVersionInputSchema = z.object({
  currentVersion: SemverSchema,
  entries: z.array(ParsedEntrySchema).max(MAX_COMMITS),
});
export type SuggestVersionInput = z.infer<typeof SuggestVersionInputSchema>;

export interface VersionSuggestion {
  nextVersion: string;
  bumpType: BumpType;
  reason: string;
}

// ---- render_changelog ------------------------------------------------------

export const RenderChangelogInputSchema = z.object({
  version: SemverSchema,
  date: IsoDateSchema.optional(),
  entries: z.array(ParsedEntrySchema).max(MAX_COMMITS),
  repoUrl: z.string().max(MAX_REPO_URL_LEN).optional(),
});
export type RenderChangelogInput = z.infer<typeof RenderChangelogInputSchema>;

export interface RenderChangelogResult {
  markdown: string;
  warnings: string[];
}

// ---- Release history (persistence) -----------------------------------------

export const SaveReleaseInputSchema = z.object({
  version: SemverSchema,
  payload: z.unknown(),
});
export type SaveReleaseInput = z.infer<typeof SaveReleaseInputSchema>;

export interface StoredRelease {
  version: string;
  payload: unknown;
  savedAt: string;
}

export interface ReleaseSummary {
  version: string;
  savedAt: string;
}

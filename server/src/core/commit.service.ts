import {
  KNOWN_COMMIT_TYPES,
  type CommitInput,
  type EntryType,
  type ParseCommitsInput,
  type ParseCommitsResult,
  type ParsedEntry,
} from "../types.js";

/**
 * Deterministic Conventional Commits parser. Given the commit list the host
 * gathered from `git log` (the server never shells out to git), it produces a
 * structured `ParsedEntry` per commit plus a `warnings[]` note for anything
 * non-conforming — nothing is ever silently dropped, and no value is invented
 * (a non-conforming commit becomes `type: "other"`, never a guessed type).
 */

const KNOWN = new Set<string>(KNOWN_COMMIT_TYPES);

// Conventional Commits header: `type(scope)!: subject`.
// Anchored, single quantifiers only — linear-time, ReDoS-safe (§S item 4).
// Groups: 1=type, 2=scope (optional), 3=bang (optional), 4=subject.
const HEADER_RE = /^([A-Za-z]+)(?:\(([^()\r\n]{1,200})\))?(!)?:[ \t]+(.+)$/;

// A trailing `(#123)` reference in the subject line.
const PR_IN_SUBJECT_RE = /\(#(\d{1,9})\)\s*$/;

// `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer token (case-sensitive per spec).
const BREAKING_FOOTER_RE = /^BREAKING[ -]CHANGE:[ \t]*(.*)$/;

/** Split a full commit message into its header line and remaining body. */
function splitMessage(message: string): { header: string; body: string } {
  const normalized = message.replace(/\r\n/g, "\n");
  const newlineIdx = normalized.indexOf("\n");
  if (newlineIdx === -1) {
    return { header: normalized.trim(), body: "" };
  }
  return {
    header: normalized.slice(0, newlineIdx).trim(),
    body: normalized.slice(newlineIdx + 1).trim(),
  };
}

/**
 * Scan a commit body for a `BREAKING CHANGE:` footer. Returns the description
 * text if present. Iterates line-by-line (no multiline regex over untrusted
 * input) so timing stays linear in body length.
 */
function findBreakingFooter(body: string): string | undefined {
  if (!body) return undefined;
  const lines = body.split("\n");
  for (const line of lines) {
    const m = BREAKING_FOOTER_RE.exec(line.trim());
    if (m) return (m[1] ?? "").trim();
  }
  return undefined;
}

function parseOne(commit: CommitInput, warnings: string[]): ParsedEntry {
  const { header, body } = splitMessage(commit.message);
  const hash = commit.hash;

  const m = HEADER_RE.exec(header);
  if (!m) {
    // Non-conforming: keep the commit as "other" and note it (never drop).
    warnings.push(
      `Commit ${hash || "(no hash)"} does not follow Conventional Commits; classified as "other".`,
    );
    const entry: ParsedEntry = {
      type: "other",
      subject: header || commit.message.trim(),
      breaking: false,
      hash,
    };
    if (body) entry.body = body;
    if (commit.prNumber !== undefined) entry.prNumber = commit.prNumber;
    return entry;
  }

  const rawType = (m[1] ?? "").toLowerCase();
  const scope = m[2]?.trim();
  const bang = m[3] === "!";
  let subject = (m[4] ?? "").trim();

  const type: EntryType = KNOWN.has(rawType) ? (rawType as EntryType) : "other";
  if (type === "other") {
    warnings.push(
      `Commit ${hash || "(no hash)"} has unrecognized type "${rawType}"; classified as "other".`,
    );
  }

  // Prefer an explicit PR field; otherwise pull a trailing `(#123)`.
  let prNumber = commit.prNumber;
  if (prNumber === undefined) {
    const prMatch = PR_IN_SUBJECT_RE.exec(subject);
    if (prMatch) {
      prNumber = Number(prMatch[1]);
      subject = subject.slice(0, prMatch.index).trim();
    }
  }

  const breakingDescription = findBreakingFooter(body);
  const breaking = bang || breakingDescription !== undefined;

  const entry: ParsedEntry = {
    type,
    subject,
    breaking,
    hash,
  };
  if (scope) entry.scope = scope;
  if (body) entry.body = body;
  if (breaking && breakingDescription) entry.breakingDescription = breakingDescription;
  if (prNumber !== undefined) entry.prNumber = prNumber;
  return entry;
}

export function parseCommits(input: ParseCommitsInput): ParseCommitsResult {
  const warnings: string[] = [];
  const entries = input.commits.map((c) => parseOne(c, warnings));
  return { entries, warnings };
}

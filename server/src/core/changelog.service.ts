import type {
  EntryType,
  ParsedEntry,
  RenderChangelogInput,
  RenderChangelogResult,
} from "../types.js";

/**
 * Deterministic Keep-a-Changelog renderer. Groups entries into the canonical
 * section order, stable-sorts within a section, and links PRs/commits only when
 * a validated http(s) repo URL is supplied. Untrusted commit text is neutralized
 * before it enters Markdown (§S item 5); missing `date`/`repoUrl` degrade to a
 * warning and still render — no value is invented.
 */

// Keep a Changelog canonical section order.
const SECTION_ORDER = [
  "Added",
  "Changed",
  "Deprecated",
  "Removed",
  "Fixed",
  "Security",
] as const;
type Section = (typeof SECTION_ORDER)[number];

/** Map a conventional-commit type onto a Keep-a-Changelog section. */
function sectionFor(entry: ParsedEntry): Section {
  const t: EntryType = entry.type;
  switch (t) {
    case "feat":
      return "Added";
    case "fix":
      return "Fixed";
    case "perf":
    case "refactor":
    case "revert":
      return "Changed";
    default:
      // chore/docs/test/build/ci/style/other — non-user-facing churn.
      return "Changed";
  }
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True only for a real calendar date in YYYY-MM-DD form. */
function isValidCalendarDate(date: string): boolean {
  if (!ISO_DATE_RE.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Neutralize a single line of untrusted text for safe inline Markdown:
 * collapse newlines, strip control chars, and escape the characters that could
 * break out of the line-item context or inject a link/image/HTML.
 */
function sanitizeInline(text: string): string {
  return text
    .replace(/\r\n/g, " ")
    .replace(/[\r\n]+/g, " ")
    // Strip C0/C1 control characters (keep normal printable text only).
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(/[\\`*_[\]<>|]/g, (ch) => `\\${ch}`)
    .trim();
}

// Only http(s) URLs may become links. No javascript:/data:/file: (§S item 5).
const HTTP_URL_RE = /^https?:\/\/[^\s<>"'`]{1,2048}$/i;
// A short commit hash suitable for a link (7–40 hex chars).
const SHORT_HASH_RE = /^[0-9a-f]{7,40}$/i;

/** Trim a trailing slash and `.git` so we can build `/pull/…` / `/commit/…` URLs. */
function normalizeRepoUrl(repoUrl: string): string | undefined {
  if (!HTTP_URL_RE.test(repoUrl)) return undefined;
  return repoUrl.replace(/\.git$/i, "").replace(/\/+$/, "");
}

function formatEntry(entry: ParsedEntry, repoBase: string | undefined): string {
  const scope = entry.scope ? `**${sanitizeInline(entry.scope)}:** ` : "";
  let line = `- ${scope}${sanitizeInline(entry.subject)}`;

  const refs: string[] = [];
  if (entry.prNumber !== undefined && Number.isInteger(entry.prNumber) && entry.prNumber >= 0) {
    refs.push(
      repoBase ? `[#${entry.prNumber}](${repoBase}/pull/${entry.prNumber})` : `#${entry.prNumber}`,
    );
  }
  if (entry.hash && SHORT_HASH_RE.test(entry.hash)) {
    const short = entry.hash.slice(0, 7);
    refs.push(repoBase ? `[\`${short}\`](${repoBase}/commit/${entry.hash})` : `\`${short}\``);
  }
  if (refs.length > 0) line += ` (${refs.join(", ")})`;
  return line;
}

export function renderChangelog(input: RenderChangelogInput): RenderChangelogResult {
  const warnings: string[] = [];

  let repoBase: string | undefined;
  if (input.repoUrl === undefined) {
    warnings.push("No repoUrl supplied — PR and commit references are rendered as plain text.");
  } else {
    repoBase = normalizeRepoUrl(input.repoUrl);
    if (repoBase === undefined) {
      warnings.push(
        "repoUrl is not a valid http(s) URL — ignored; references rendered as plain text.",
      );
    }
  }

  let date = input.date;
  if (date === undefined) {
    warnings.push("No date supplied — the release header omits a date.");
  } else if (!isValidCalendarDate(date)) {
    warnings.push(`date "${date}" is not a real calendar date — omitted from the header.`);
    date = undefined;
  }

  // Bucket entries into sections, preserving input order (stable sort).
  const buckets = new Map<Section, ParsedEntry[]>();
  const breaking: ParsedEntry[] = [];
  for (const entry of input.entries) {
    if (entry.breaking) breaking.push(entry);
    const section = sectionFor(entry);
    const list = buckets.get(section);
    if (list) list.push(entry);
    else buckets.set(section, [entry]);
  }

  const header = date ? `## [${input.version}] - ${date}` : `## [${input.version}]`;
  const lines: string[] = [header, ""];

  if (breaking.length > 0) {
    lines.push("### ⚠ BREAKING CHANGES", "");
    for (const entry of breaking) {
      const desc = entry.breakingDescription
        ? sanitizeInline(entry.breakingDescription)
        : sanitizeInline(entry.subject);
      lines.push(`- ${desc}`);
    }
    lines.push("");
  }

  for (const section of SECTION_ORDER) {
    const list = buckets.get(section);
    if (!list || list.length === 0) continue;
    lines.push(`### ${section}`, "");
    for (const entry of list) lines.push(formatEntry(entry, repoBase));
    lines.push("");
  }

  if (input.entries.length === 0) {
    warnings.push("No entries supplied — the changelog section is empty.");
    lines.push("_No changes recorded._", "");
  }

  // Trim a trailing blank line for a clean single newline at EOF.
  const markdown = lines.join("\n").replace(/\n+$/, "\n");
  return { markdown, warnings };
}

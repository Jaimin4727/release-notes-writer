---
name: changelog
description: Generate a developer-facing changelog / release from a git commit range. Use this whenever the user asks to "cut a release", "write a changelog", "what changed since v1.2.0", "prepare release notes for developers", bump the version, or produce a CHANGELOG.md entry. All versions, PR numbers, and commit hashes MUST come from this skill's deterministic tools — never write them freehand.
---

# Developer changelog & release

This skill turns a range of git commits into a Keep-a-Changelog section, with the next version chosen deterministically. Facts (version bump, PR numbers, commit hashes, grouping) come from the `releasenotes` MCP server — you only choose the prose framing.

**The server never runs git.** You gather the commits and pass them in.

## Workflow

1. **Collect the commit range.** Ask the user for the range if unclear (e.g. `v1.2.0..HEAD`). Have the host run:

   ```bash
   git log <range> --pretty=format:'%H%x1f%s%x1f%b%x1e'
   ```

   Split on the record separator (`\x1e`) and field separator (`\x1f`) into `{ hash, message }` objects. The `message` should be the subject followed by the body (join subject + body with `\n\n`). If a PR number is known out-of-band, set `prNumber`; otherwise the parser reads a trailing `(#123)`.

2. **Parse.** Call `parse_commits` with `{ commits: [{ hash, message, prNumber? }] }`. It returns `entries[]` (structured) and `warnings[]`. Surface any warnings about non-conforming commits — they are kept as type `"other"`, never dropped.

3. **Suggest the version.** Call `suggest_version` with `{ currentVersion, entries }` (get `currentVersion` from the latest git tag or the user). Use the returned `nextVersion` — do not compute a bump yourself.

4. **Render.** Call `render_changelog` with `{ version, date, entries, repoUrl? }`:
   - `date` in `YYYY-MM-DD` (today, unless the user specifies otherwise).
   - `repoUrl` is the http(s) repository URL so PRs/commits become links. Omit it if unknown — the tool warns and falls back to plain text rather than inventing links.

5. **Present** the returned `markdown` verbatim as the changelog entry, and report any `warnings` (missing date/repoUrl, non-conforming commits).

6. **Optionally persist.** If the user wants to keep it, call `save_release` with `{ version, payload: { markdown, … } }`.

## Rules

- Never invent, guess, or "clean up" a version number, PR number, or commit hash — echo exactly what the tools return.
- The same `entries` from step 2 feed the `release-notes`, `exec-summary`, and `announce` skills — reuse them instead of re-parsing.
- If the user only wants the version bump, stop after `suggest_version`.

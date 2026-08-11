---
name: release-notes
description: Write customer-facing release notes from a git commit range. Use this whenever the user asks for "customer release notes", "user-facing changelog", "what's new for users", "release announcement notes", or notes aimed at end users rather than developers. Version numbers and the set of shipped changes MUST come from this skill's deterministic tools — never invent them.
---

# Customer-facing release notes

This skill reframes the same parsed commits into notes an end user (not a developer) will read: benefit-led, jargon-free, grouped by what the user can now do. The **facts** (version, which changes shipped, breaking changes) come from the `releasenotes` MCP server; you supply audience-appropriate wording.

## Workflow

1. **Reuse the parse if you have it.** If the `changelog` skill already ran, reuse its `entries` and suggested `version`. Otherwise: gather the commit range, call `parse_commits`, then `suggest_version` (see the `changelog` skill for the exact `git log` command).

2. **Translate, don't fabricate.** For each entry decide whether it's user-visible:
   - `feat` → "New" / "You can now …"
   - `fix` → "Fixed"
   - breaking changes → a clear **Action required** callout using the entry's `breakingDescription`.
   - `chore`/`docs`/`ci`/`build`/`test`/internal `refactor` → usually omit from customer notes (they aren't user-visible), unless the user asks for completeness.

3. **Anchor every claim to an entry.** Only describe changes that exist in `entries`. Do not promise fixes or features that aren't in the parsed set. Keep the exact `version` from `suggest_version`.

4. **Draft the notes.** Lead with a one-line summary of the release, then grouped bullets ("New", "Improved", "Fixed", "Action required"). Use plain language and user benefits, not commit subjects verbatim.

5. **Optionally persist** with `save_release` (`payload` can hold both the developer changelog and these customer notes).

## Rules

- Never state a version, count, or date the tools didn't return.
- If a change's user impact is unclear, ask the user rather than guessing — or omit it and note that you did.
- Breaking changes must always be surfaced to customers, even if worded gently.

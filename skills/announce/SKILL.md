---
name: announce
description: Draft a release announcement for a blog, changelog page, email, or social post. Use this whenever the user asks to "announce the release", "write a launch post", "draft a release tweet/email", "blog post for this version", or promotional copy for what shipped. The version and the shipped changes MUST come from this skill's deterministic tools — never invent features or numbers.
---

# Release announcement

This skill drafts promotional announcement copy (blog, email, or social) from the same parsed commits. The **facts** (version, headline features, breaking changes) come from the `releasenotes` MCP server; you write the marketing voice.

## Workflow

1. **Reuse or produce the parse.** Reuse `entries` + suggested `version` from the `changelog` skill if available; otherwise run `parse_commits` then `suggest_version` (see the `changelog` skill for the `git log` command).

2. **Pick the format.** Confirm the channel with the user if unclear:
   - **Blog / changelog page** — headline, intro paragraph, highlighted features with short benefit blurbs, an upgrade/breaking-changes note, a call to action.
   - **Email** — subject line + short body + CTA.
   - **Social post** — 1–3 tight sentences, optional emoji, link placeholder.

3. **Feature the highlights.** Choose the most compelling `feat` entries as headline items. Describe them by user benefit, not commit text. Always include an upgrade/action note if any entry is breaking.

4. **Stay grounded.** Only announce features and fixes present in `entries`. Use the exact `version` from `suggest_version`. Do not invent availability dates, pricing, or performance numbers — insert clear `[placeholder]` markers for anything the user must supply (links, dates, quotes).

5. **Optionally persist** via `save_release`.

## Rules

- Enthusiasm is fine; fabrication is not — every concrete claim traces to an entry or user-supplied fact.
- Mark unknowns as `[placeholder]` rather than guessing.
- Never overstate a change beyond what its entry says it does.

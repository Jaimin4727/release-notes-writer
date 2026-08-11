---
name: exec-summary
description: Write a brief executive / stakeholder summary of a release. Use this whenever the user asks for an "executive summary", "summary for leadership", "TL;DR of the release", "what to tell my manager/stakeholders", or a high-level rollup of what shipped and why it matters. The version and the underlying set of changes MUST come from this skill's deterministic tools — never invent scope or metrics.
---

# Executive summary of a release

This skill produces a short, outcome-focused summary for a non-technical stakeholder from the same parsed commits. The **facts** (version, breaking changes, the change set) come from the `releasenotes` MCP server; you distill them into themes and business impact.

## Workflow

1. **Reuse or produce the parse.** Reuse `entries` + suggested `version` from the `changelog` skill if available; otherwise run `parse_commits` then `suggest_version` (see the `changelog` skill for the `git log` command).

2. **Cluster into themes.** Group `entries` into a handful of themes (e.g. "reliability", "new capabilities", "performance"). Count features vs fixes from the entries — do not estimate counts you can't derive.

3. **Lead with impact.** Write 3–6 sentences (or tight bullets):
   - the version and a one-line headline of the release,
   - the 2–4 most significant themes,
   - any breaking change and the action it requires,
   - risk/rollout note only if the user provides one.

4. **Stay grounded.** Every claim maps to an entry or to information the user gave you. Do not invent adoption numbers, timelines, revenue impact, or "X% faster" figures — if the user wants those, ask for the data.

5. **Optionally persist** via `save_release`.

## Rules

- Keep it short and jargon-free; a stakeholder should grasp it in under a minute.
- Never fabricate metrics, dates, or scope beyond the parsed `entries`.
- Use the exact `version` from `suggest_version`.

# Release Notes Writer — Claude Code plugin

Turn a git commit range into audience-tuned release documents — a developer changelog, customer release notes, an executive summary, and an announcement — all from **one deterministic parse**. Version numbers, PR numbers, and commit hashes are computed by a bundled MCP server, never hallucinated by the model.

## What's inside

- **A dependency-free MCP server** (`server/`) that does only the deterministic work: parsing [Conventional Commits](https://www.conventionalcommits.org/), suggesting the next [SemVer](https://semver.org/), rendering a [Keep a Changelog](https://keepachangelog.com/) section, and persisting release history.
- **Four prompt-only skills** that reuse the *same* parsed entries to write for four different audiences:
  - `changelog` — developer-facing Keep-a-Changelog entry (runs the full parse → version → render pipeline).
  - `release-notes` — customer-facing, benefit-led notes.
  - `exec-summary` — a short stakeholder rollup.
  - `announce` — blog / email / social launch copy.

## Design principles

- **The server never runs git.** The host gathers commits (`git log`) and passes them in as tool input — no shelling out, no network, no `child_process`.
- **Never invent a fact.** Every tool returns a `warnings[]` array and degrades gracefully (missing `repoUrl` → plain-text refs + warning; missing `date` → header without a date) rather than fabricating a value.
- **Deterministic core, prompt-only skills.** The server formats; the skills phrase. No API key, offline, sandboxed.

## Install

### Try it for one session

```bash
claude --plugin-dir /path/to/release-notes-writer
```

### Install as a personal plugin

Copy the `release-notes-writer/` directory into your Claude Code plugins directory, or install from this repo's marketplace manifest (`.claude-plugin/marketplace.json`):

```
/plugin marketplace add Jaimin4727/release-notes-writer
/plugin install release-notes-writer@release-notes-writer-marketplace
```

The plugin ships a **pre-built, dependency-free bundle** (`server/dist/index.cjs`), so there is no `npm install` at install time.

## Usage

Ask naturally and the matching skill activates:

- "Cut a release from `v1.2.0..HEAD`." → `changelog`
- "Write customer release notes for this version." → `release-notes`
- "Give me an executive summary of what shipped." → `exec-summary`
- "Draft a launch blog post for the release." → `announce`

Each skill has the host run `git log <range> --pretty=…`, passes the commits to `parse_commits`, gets the next version from `suggest_version`, and renders. See the worked example below.

### Worked example

Given commits:

```
feat(api): add pagination to list endpoint (#123)
fix(ui): correct button alignment
chore: bump deps
feat!: drop node 16 support
refactor(core): restructure parser

BREAKING CHANGE: the parse() signature changed.
```

`parse_commits` → 5 structured entries (2 breaking). `suggest_version` with `currentVersion: "1.2.3"` → **`2.0.0`** (`major`, because there is a breaking change). `render_changelog` with `version: "2.0.0"`, `date: "2026-08-10"`, `repoUrl: "https://github.com/Jaimin4727/release-notes-writer"` produces this exact Markdown:

```markdown
## [2.0.0] - 2026-08-10

### ⚠ BREAKING CHANGES

- drop node 16 support
- the parse() signature changed.

### Added

- **api:** add pagination to list endpoint ([#123](https://github.com/Jaimin4727/release-notes-writer/pull/123))
- drop node 16 support

### Changed

- bump deps
- **core:** restructure parser

### Fixed

- **ui:** correct button alignment
```

Notes on the output: entries are grouped into the canonical Keep-a-Changelog order (Added → Changed → Fixed), breaking changes are surfaced in their own section, and the `#123` PR reference becomes a link because a valid `repoUrl` was supplied. If `repoUrl` is omitted, `#123` renders as plain text and a warning is returned — the tool never invents a link. (Commit references would also be linked here if each commit carried a hash.)

## Development

All commands run from `server/`:

```bash
npm install
npm run typecheck   # tsc --noEmit (strict mode)
npm run build       # esbuild -> dist/index.cjs (single bundled file, zero runtime deps)
npm test            # build + end-to-end smoke test over real MCP stdio
```

After any change to `server/src/**`, **rebuild `dist/index.cjs`** — the plugin loads the compiled bundle, not the TypeScript source.

## MCP tools reference

| Tool | Purpose |
|------|---------|
| `parse_commits` | Parse a commit list into structured `entries[]` + `warnings[]`. |
| `suggest_version` | Suggest the next semver from `currentVersion` + `entries`. |
| `render_changelog` | Render a Keep-a-Changelog Markdown section. |
| `save_release` | Persist a release payload under its semver version. |
| `list_releases` | List stored releases (version + timestamp). |
| `get_release` | Fetch a stored release by version. |
| `delete_release` | Delete a stored release by version. |

## Security model

- No network, no `child_process`, no `eval`. The server reads exactly one env var (`RELEASE_NOTES_DATA_DIR`) and writes only inside `${CLAUDE_PLUGIN_DATA}/store`.
- On-disk keys are allowlisted (`^[A-Za-z0-9:_-]{1,200}$`); semver versions are validated then reversibly **encoded** to that allowlist — the allowlist is the sole path-traversal defense and is never loosened.
- All inputs are zod-validated with hard size caps; regexes are anchored and linear-time (ReDoS-safe); untrusted commit text is neutralized before entering Markdown.
- See [`SECURITY-AUDIT.md`](./SECURITY-AUDIT.md) and the Security model section of [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## Documentation

- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — the current implementation, cited to file/line, with the security model.
- [`docs/DESIGN-PLAN.md`](./docs/DESIGN-PLAN.md) — objective, design decisions, and the phased build plan.

## Limitations

- Input is a commit **list**, not a git repository — the host must run `git log` and supply the commits (this is deliberate: the server never shells out).
- Changelog grouping follows a fixed mapping from commit type to Keep-a-Changelog section; it does not infer "Deprecated"/"Removed"/"Security" semantics beyond breaking changes.
- SemVer suggestion uses the standard breaking→major / feat→minor / else→patch rule and does not special-case `0.x` pre-1.0 semantics.

## Related plugins

Part of a family of deterministic-core Claude Code plugins that route facts through a sandboxed MCP server so numbers, IDs, and structure are never hallucinated:

- **release-notes-writer** (this plugin) — commits → changelog / release notes.
- [**saas-metrics**](../saas-metrics) — CSV / totals → auditable SaaS metrics.
- [**prd-writer**](../prd-writer) — draft / validate / version PRDs.

## License

MIT

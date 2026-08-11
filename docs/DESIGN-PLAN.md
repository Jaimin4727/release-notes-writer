# Release Notes Writer — Design & Implementation Plan

## 1. Objective

Build a standalone, publishable Claude Code plugin that turns a git commit range into four audience-tuned release documents (developer changelog, customer release notes, executive summary, announcement) from a **single deterministic parse**, so that version numbers, PR numbers, and commit hashes can never be hallucinated. The plugin clones the proven architecture of `academic-assistant` and shares no code with it.

## 2. Key design decisions (read before coding)

- **D1 — Deterministic server, prompt-only skills.** The MCP server does only parsing, semver math, changelog rendering, and persistence. All audience/tone writing lives in the four `SKILL.md` prompts. No API key, no LLM calls from the server.
- **D2 — The server never runs git.** The host runs `git log` and passes the commit list as tool input. No `child_process`, no network. This keeps the server sandboxed and offline.
- **D3 — Degrade, never invent.** Every deterministic function returns a `warnings[]` array and omits/degrades on missing input (missing `repoUrl` → plain-text refs; missing `date` → dateless header; non-conforming commit → `type:"other"`). This is the analog of `academic-assistant`'s `(n.d.)` citation degradation.
- **D4 — Hexagonal boundaries.** `core/*` and `ports/*` import neither the MCP SDK nor `fs`. `adapters/mcp.server.ts` and `index.ts` are the only protocol/IO files. `index.ts` is the composition root.
- **D5 — Zod at the boundary, typed errors inward.** Inputs are zod-validated in the adapter; the core throws `PluginError(code, message)`; `guarded()` converts any throw into `isError: true` so the server never crashes.
- **D6 — Allowlisted storage keys + semver encoding.** The on-disk allowlist `^[A-Za-z0-9:_-]{1,200}$` is the sole path-traversal defense and is never loosened. Semver versions (which contain `.` / `+`) are validated then reversibly encoded (`.`→`__dot__`, `+`→`__plus__`) before hitting `FileStorage`.
- **D7 — Single bundled, dependency-free artifact.** esbuild produces `server/dist/index.cjs` (`.cjs`, not `.js` under `"type":"module"`). `dist/` is committed; `node_modules` is not. Runtime deps: `@modelcontextprotocol/sdk` + `zod` only.

## 3. Architecture

```
server/src/
  index.ts                 composition root
  adapters/mcp.server.ts   MCP tool registration + zod validation + guarded/ok/fail
  core/
    commit.service.ts      parseCommits(commits) -> { entries, warnings }
    version.service.ts     suggestVersion(currentVersion, entries) -> { nextVersion, bumpType, reason }
    changelog.service.ts   renderChangelog(version, date?, entries, repoUrl?) -> { markdown, warnings }
    release.service.ts     saveRelease / listReleases / getRelease / deleteRelease
  ports/storage.ts         Storage + FileStorage + MemoryStorage
  types.ts                 zod schemas, inferred types, output interfaces, MAX_* caps
  errors.ts                PluginError + PluginErrorCode + isPluginError
```

Data flow: **host gathers commits → `parse_commits` → `suggest_version` → `render_changelog` → (optional) `save_release`**, with the parsed `entries` reused across all four skills.

## 4. Directory layout

```
release-notes-writer/
  .claude-plugin/plugin.json   manifest (name, version, hooks→, mcpServers→)
  .mcp.json                    server "releasenotes", env RELEASE_NOTES_DATA_DIR
  hooks/hooks.json             SessionStart → scripts/ensure-data-dir.sh
  scripts/ensure-data-dir.sh   idempotent mkdir -p of the data dir
  skills/{changelog,release-notes,exec-summary,announce}/SKILL.md
  server/
    package.json  tsconfig.json
    src/{index,types,errors}.ts
    src/ports/storage.ts
    src/core/{commit,version,changelog,release}.service.ts
    src/adapters/mcp.server.ts
    test/smoke.mjs
    dist/index.cjs             committed build artifact
  docs/{ARCHITECTURE,DESIGN-PLAN}.md
  README.md  SECURITY-AUDIT.md  LICENSE  .gitignore  marketplace.json
```

## 5. Implementation phases

| Phase | Deliverable | Acceptance check |
|-------|-------------|------------------|
| 0 | Scaffold tree | tree matches layout |
| 1 | `types.ts`, `errors.ts`, `ports/storage.ts`, `core/*` | `tsc --noEmit` clean |
| 2 | `adapters/mcp.server.ts`, `index.ts` | `tsc` still clean |
| 3 | `test/smoke.mjs` | `npm test` → `SMOKE TEST PASSED` |
| 4 | plugin shell (manifest, `.mcp.json`, hooks, script, 4 skills) | JSON parses; `claude plugin validate .` passes |
| 5 | `docs/*`, `README.md` | accurate worked example |
| 6 | §S security items + `SECURITY-AUDIT.md` + security tests | security tests pass; `npm audit --omit=dev` clean |
| 7 | publish: repo, CI, marketplace, demo | CI green |

## 6. Tool contracts

- **`parse_commits`** — in: `{ commits: [{ hash?, message, prNumber? }] }` (≤5000). out: `{ entries: ParsedEntry[], warnings: string[] }`. A `ParsedEntry` is `{ type, scope?, subject, body?, breaking, breakingDescription?, prNumber?, hash }`.
- **`suggest_version`** — in: `{ currentVersion: semver, entries }`. out: `{ nextVersion, bumpType: "major"|"minor"|"patch", reason }`.
- **`render_changelog`** — in: `{ version: semver, date?: YYYY-MM-DD, entries, repoUrl?: http(s) }`. out: `{ markdown, warnings }`.
- **`save_release`** — in: `{ version: semver, payload: unknown }`. out: `{ version, savedAt }`.
- **`list_releases`** — out: `{ releases: [{ version, savedAt }] }`.
- **`get_release`** — in: `{ version }`. out: `StoredRelease` or `NOT_FOUND`.
- **`delete_release`** — in: `{ version }`. out: `{ deleted: true }` or `NOT_FOUND`.

## 7. Verification transcript

From `server/`:

```
npm install
npm run typecheck   # clean
npm test            # → SMOKE TEST PASSED
```

The smoke test asserts: all seven tools registered; feat/fix/chore parsed with scope + PR; BREAKING via both `!` and footer; semver bump correct for major/minor/patch; changelog grouping + canonical order + embedded date + repoUrl links; warnings on missing date/repoUrl; non-conforming commit → "other" + warning; Markdown-injection neutralized; invalid input → `isError`; and release save/list/get/delete with the semver key round-tripping.

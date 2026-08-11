# Architecture — release-notes-writer

A maintainer's walkthrough of the plugin as it is actually built. Claims are cited to `file:line` so you can jump straight to the code.

## 1. Executive summary

`release-notes-writer` is a Claude Code plugin whose MCP server does only **deterministic** release work — Conventional-Commit parsing, SemVer bumping, Keep-a-Changelog rendering, and release-history persistence — while four prompt-only skills reuse the parsed result to write for four audiences. The server holds no LLM logic, makes no network calls, and never shells out to git: the host supplies the commit list as tool input.

The design mirrors the `academic-assistant` reference: a hexagonal core that is trivially testable against in-memory storage, a single crash-safe adapter boundary, and a "degrade with a warning, never invent" contract on every deterministic function.

## 2. Architecture overview

Hexagonal layering (`server/src/`):

```
index.ts                 composition root — reads env, wires storage → services → stdio
adapters/mcp.server.ts   the ONLY file that imports the MCP SDK; zod-validates at the boundary
core/                    pure business logic — imports neither MCP nor fs
  commit.service.ts      Conventional Commits parser
  version.service.ts     SemVer bump suggestion
  changelog.service.ts   Keep-a-Changelog renderer + Markdown-injection neutralization
  release.service.ts     Storage-backed release history (semver-key encoding)
ports/storage.ts         Storage interface + FileStorage (prod) / MemoryStorage (tests)
types.ts                 zod schemas + inferred types + hard input caps
errors.ts                PluginError + code enum
```

**The rule:** `core/*` and `ports/storage.ts` import neither `@modelcontextprotocol/sdk` nor the MCP types. Only `adapters/mcp.server.ts` (`server/src/adapters/mcp.server.ts:1`) and `index.ts` (`server/src/index.ts:1`) are protocol/IO-aware. This is what lets the core run against `MemoryStorage` in the smoke test with zero mocking.

## 3. Core services

- **`commit.service.ts`** — `parseCommits` (`server/src/core/commit.service.ts:127`) maps each commit to a `ParsedEntry`. The header regex (`server/src/core/commit.service.ts:26`) is anchored with single quantifiers only (ReDoS-safe). BREAKING is detected via a `!` bang or a `BREAKING CHANGE:` footer scanned line-by-line (`server/src/core/commit.service.ts:44`). A PR number comes from an explicit field or a trailing `(#123)`. Non-conforming commits become `type: "other"` with a warning and are **never dropped** (`server/src/core/commit.service.ts:60`).
- **`version.service.ts`** — `suggestVersion` (`server/src/core/version.service.ts:57`): major if any entry is breaking, else minor if any is `feat`, else patch. The numeric core is bumped mechanically; prerelease/build metadata is dropped on bump.
- **`changelog.service.ts`** — `renderChangelog` (`server/src/core/changelog.service.ts:101`) buckets entries into the canonical Keep-a-Changelog order (`server/src/core/changelog.service.ts:17`), lists breaking changes first, and links PRs/commits only when `repoUrl` passes `HTTP_URL_RE` (`server/src/core/changelog.service.ts:73`). `sanitizeInline` (`server/src/core/changelog.service.ts:61`) strips control chars and escapes Markdown metacharacters so untrusted commit text cannot inject links/HTML.
- **`release.service.ts`** — `ReleaseService` (`server/src/core/release.service.ts:42`) persists releases. The semver version is validated then reversibly encoded (`.`→`__dot__`, `+`→`__plus__`) to the on-disk allowlist (`server/src/core/release.service.ts:31`).

## 4. Entry point and initialization flow

`main()` (`server/src/index.ts:16`) reads `RELEASE_NOTES_DATA_DIR`; if set it constructs `FileStorage`, otherwise `MemoryStorage` (`server/src/index.ts:18`). It builds `ReleaseService`, calls `buildServer` (`server/src/adapters/mcp.server.ts:52`), logs a startup line **to stderr** (stdout is the JSON-RPC channel — `server/src/index.ts:23`), and connects a `StdioServerTransport`.

## 5. MCP tools — the API surface

`buildServer` registers seven tools (`server/src/adapters/mcp.server.ts:52`). Every handler is wrapped by `guarded` (`server/src/adapters/mcp.server.ts:41`), which converts any throw into an MCP result with `isError: true` via `fail` (`server/src/adapters/mcp.server.ts:31`) — the server never crashes on bad input. Inputs are zod-validated at the boundary using the schemas in `types.ts`.

| Tool | Handler | Core call |
|------|---------|-----------|
| `parse_commits` | `mcp.server.ts:54` | `parseCommits` |
| `suggest_version` | `mcp.server.ts:68` | `suggestVersion` |
| `render_changelog` | `mcp.server.ts:82` | `renderChangelog` |
| `save_release` / `list_releases` / `get_release` / `delete_release` | `mcp.server.ts:96`+ | `ReleaseService` |

## 6. Sequence — a representative "cut a release" flow

1. The `changelog` skill has the host run `git log <range>` and builds `{ hash, message }[]`.
2. `parse_commits` → `entries[]` + `warnings[]`.
3. `suggest_version(currentVersion, entries)` → `{ nextVersion, bumpType, reason }`.
4. `render_changelog(version, date, entries, repoUrl?)` → `{ markdown, warnings }`.
5. Optionally `save_release(version, payload)` writes `${CLAUDE_PLUGIN_DATA}/store/release__2__0__0.json`.
6. The `release-notes` / `exec-summary` / `announce` skills reuse the same `entries`.

## 7. Security model

The threat model treats **commit text, versions, and repo URLs as untrusted input**. Defenses:

1. **Input caps (§S-1).** Every schema in `types.ts` carries hard limits (`MAX_COMMITS=5000`, `MAX_MESSAGE_LEN=50000`, etc. — `server/src/types.ts:12`) so a hostile payload is rejected before the core runs.
2. **Storage-key safety (§S-2).** The on-disk allowlist `^[A-Za-z0-9:_-]{1,200}$` (`server/src/ports/storage.ts:36`) is validated in `pathFor` before any path is built. Semver versions are validated then reversibly encoded down to it (`server/src/core/release.service.ts:31`) — the allowlist is never loosened, so a key can never traverse outside the root.
3. **Prototype-pollution resistance (§S-3).** Persistence uses explicit `StoredRelease` shapes and never spreads untrusted keys into an object literal; lookups go through `Map`/allowlisted keys.
4. **ReDoS resistance (§S-4).** All regexes (`HEADER_RE`, `SEMVER_RE`, `HTTP_URL_RE`) are anchored with single quantifiers and no nested repetition; the footer scan is line-by-line; inputs are length-capped.
5. **Injection-safe output (§S-5).** `sanitizeInline` (`server/src/core/changelog.service.ts:61`) strips control characters and escapes Markdown metacharacters; only `http(s)` URLs become links (`server/src/core/changelog.service.ts:73`); commit hashes are validated as 7–40 hex chars and PR numbers as integers before linking.
6. **Numeric safety (§S-6).** SemVer components are parsed from a validated regex; no user arithmetic reaches division.
7. **Error hygiene (§S-7).** `PluginError` messages carry only the sanitized key, never a filesystem path or stack trace (`server/src/errors.ts:7`); diagnostics go to stderr only.
8. **Robust reads (§S-8).** `FileStorage.get` caps value size and turns corrupt JSON into a `STORAGE_ERROR` rather than a crash (`server/src/ports/storage.ts:66`).
9. **Supply chain (§S-9).** Two runtime deps only (`@modelcontextprotocol/sdk`, `zod`); everything else is a dev dependency bundled away by esbuild.
10. **Least surface (§S-10).** No `fetch`/`http`, no `child_process`, no `eval`; one env var read; writes confined to the data dir.

Each item has a proving test — see [`../SECURITY-AUDIT.md`](../SECURITY-AUDIT.md).

## 8. Configuration reference

| Variable | Set by | Purpose |
|----------|--------|---------|
| `RELEASE_NOTES_DATA_DIR` | `.mcp.json` → `${CLAUDE_PLUGIN_DATA}/store` | Persistent release-history root. Absent → in-memory storage. |

## 9. Known limitations / technical debt

- Non-`feat`/`fix` conventional types (`chore`, `docs`, `ci`, …) all map to the **Changed** section; the renderer does not distinguish "Deprecated"/"Removed"/"Security" beyond breaking changes.
- SemVer suggestion does not apply special `0.x` pre-1.0 rules.
- Release listing sorts by string `localeCompare`, not semver precedence.

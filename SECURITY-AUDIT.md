# Security Audit — release-notes-writer

Threat model: **commit messages, versions, repo URLs, and stored payloads are untrusted input.** The server runs sandboxed inside Claude Code — no network, no `child_process`, one env var, and all writes confined to `${CLAUDE_PLUGIN_DATA}/store`. Each item below lists the control and the automated test that proves it. Tests live in `server/test/security.mjs` (run via `npm test`).

| # | Item | Control (where) | Proving test |
|---|------|-----------------|--------------|
| 1 | **Input bounds / DoS caps** | Every zod schema carries hard caps: `MAX_COMMITS=5000`, `MAX_MESSAGE_LEN=50000`, `MAX_HASH_LEN=100`, `MAX_VERSION_LEN=256`, `MAX_REPO_URL_LEN=2048`, `MAX_RELEASES=500`, `MAX_RELEASE_PAYLOAD_BYTES=2_000_000` (`server/src/types.ts`). | §S-1: a 5001-commit payload returns `isError`. |
| 2 | **Storage-key safety** | On-disk allowlist `^[A-Za-z0-9:_-]{1,200}$` validated in `pathFor` before any path is built (`server/src/ports/storage.ts`). Semver versions (which contain `.`/`+`) are validated against `SEMVER_RE`, then reversibly encoded with single-underscore tokens (`.`→`_d_`, `+`→`_p_`) that avoid FileStorage's own `__` escape (`server/src/core/release.service.ts`). The allowlist is never loosened. | §S-2: `../../etc/passwd`, `a@v1`, trailing-space, and `1.0.0/../x` versions rejected; `1.0.0` vs `1.0.0-beta.1` stored in separate files and round-trip; every persisted filename stays inside the data dir. |
| 3 | **Prototype-pollution resistance** | Stored records use explicit `StoredRelease` shapes; untrusted keys are never spread into an object literal; payloads move through `JSON.parse`/`stringify`, which materialize `__proto__` as an own data property, not a prototype mutation. | §S-3: a payload `{"__proto__":{"polluted":true}}` round-trips as data, `{}.polluted` stays `undefined`, and the server stays healthy afterward. |
| 4 | **ReDoS resistance** | `HEADER_RE`, `SEMVER_RE`, `HTTP_URL_RE` are anchored with single quantifiers and no nested repetition; the `BREAKING CHANGE:` footer is scanned line-by-line; all inputs are length-capped. | §S-4: 200 commits of adversarial 49 KB messages parse in well under a 3 s budget. |
| 5 | **Untrusted text in output** | `sanitizeInline` strips control chars and escapes Markdown metacharacters (`` \ ` * _ [ ] < > | ``); only `http(s)` URLs (validated by `HTTP_URL_RE`) become links; commit hashes must match `^[0-9a-f]{7,40}$` and PR numbers must be integers before linking (`server/src/core/changelog.service.ts`). | §S-5: `javascript:`/`data:`/`file:` repo URLs produce a warning and no link; `<script>` and `](javascript:…)` in a subject are stripped/escaped. |
| 6 | **Numeric safety** | SemVer components are parsed from a validated regex; no user-supplied arithmetic reaches division; bumps are integer increments (`server/src/core/version.service.ts`). No NaN/Infinity path exists. | Covered by the smoke test's major/minor/patch assertions; invalid semver → `isError`. |
| 7 | **Error hygiene** | `PluginError` messages carry only the sanitized key — never a filesystem path or stack trace (`server/src/errors.ts`); all diagnostics go to stderr, never stdout. | §S-7: the corrupt-read error contains neither the data-dir path, `/private/`, nor a ` at ` stack frame. |
| 8 | **Robust storage reads** | `FileStorage.get` caps value size (`MAX_VALUE_BYTES`) and converts corrupt JSON into a `STORAGE_ERROR` instead of crashing; `listReleases` skips an unreadable entry so one bad file can't break the whole listing (`server/src/ports/storage.ts`, `server/src/core/release.service.ts`). | §S-8: a hand-corrupted on-disk file makes `get_release` return `STORAGE_ERROR` (not a crash) and `list_releases` still succeeds. |
| 9 | **Supply chain** | Two runtime dependencies only — `@modelcontextprotocol/sdk` and `zod`; all build tooling is a dev dependency bundled away by esbuild. | `npm audit --omit=dev --audit-level=high` → 0 vulnerabilities. |
| 10 | **Least surface** | No `fetch`/`http`, no `child_process`, no `eval`; exactly one env var (`RELEASE_NOTES_DATA_DIR`) is read; writes confined to the data dir. | `grep -nE "child_process|fetch\(|eval\(|from ['\"]http" server/dist/index.cjs` → no hits. |

## Running the audit

```bash
cd server
npm test                                 # smoke + security suites (both must print PASSED)
npm audit --omit=dev --audit-level=high  # expect 0 vulnerabilities
grep -nE "child_process|fetch\(|\beval\(|from ['\"]http" dist/index.cjs   # expect no hits
```

## Residual notes

- The server trusts the host to have run `git log`; it does not authenticate the commit list. This is acceptable because the plugin runs locally under the user's own session.
- `list_releases` silently skips a corrupt record rather than surfacing it; `get_release` on that specific version still returns `STORAGE_ERROR`. This favors availability of the listing over loud failure.

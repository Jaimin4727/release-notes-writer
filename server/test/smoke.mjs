// End-to-end smoke test: spawns the bundled server over stdio with a real
// MCP client and exercises every tool the skills depend on.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const assert = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exit(1); } };
const parse = (res) => JSON.parse(res.content[0].text);

const transport = new StdioClientTransport({
  command: "node",
  args: [fileURLToPath(new URL("../dist/index.cjs", import.meta.url))],
});
const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
const names = tools.map((t) => t.name).sort();
console.log("tools:", names.join(", "));
for (const t of ["parse_commits","suggest_version","render_changelog","save_release","list_releases","get_release","delete_release"]) {
  assert(names.includes(t), `missing tool ${t}`);
}

// 1) parse_commits: feat/fix/chore with scope + PR, BREAKING via ! and footer,
//    non-conforming -> "other" + warning, never dropped.
const commits = [
  { hash: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0", message: "feat(api): add pagination to list endpoint (#123)" },
  { hash: "b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1", message: "fix(ui): correct button alignment", prNumber: 45 },
  { hash: "c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2", message: "chore: bump deps" },
  { hash: "d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3", message: "feat!: drop node 16 support" },
  { hash: "e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4", message: "refactor(core): restructure parser\n\nBREAKING CHANGE: the parse() signature changed." },
  { hash: "f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5", message: "totally freeform commit message" },
];
const parsed = parse(await client.callTool({ name: "parse_commits", arguments: { commits } }));
assert(parsed.entries.length === 6, "all commits parsed, none dropped");
const feat = parsed.entries[0];
assert(feat.type === "feat" && feat.scope === "api" && feat.prNumber === 123, "feat scope + PR from (#123)");
assert(!feat.subject.includes("#123"), "PR stripped from subject");
const fix = parsed.entries[1];
assert(fix.type === "fix" && fix.scope === "ui" && fix.prNumber === 45, "fix scope + PR field");
assert(parsed.entries[2].type === "chore", "chore parsed");
assert(parsed.entries[3].breaking === true, "BREAKING via ! bang");
assert(parsed.entries[4].breaking === true && parsed.entries[4].breakingDescription.includes("parse()"), "BREAKING via footer + description");
const other = parsed.entries[5];
assert(other.type === "other", "non-conforming -> other");
assert(parsed.warnings.some((w) => w.includes("other")), "warning emitted for non-conforming");

// 2) suggest_version: major (breaking) / minor (feat) / patch (neither).
const major = parse(await client.callTool({ name: "suggest_version", arguments: { currentVersion: "1.2.3", entries: parsed.entries } }));
assert(major.nextVersion === "2.0.0" && major.bumpType === "major", "breaking -> major 2.0.0");
const minorEntries = parsed.entries.filter((e) => !e.breaking);
const minor = parse(await client.callTool({ name: "suggest_version", arguments: { currentVersion: "1.2.3", entries: minorEntries } }));
assert(minor.nextVersion === "1.3.0" && minor.bumpType === "minor", "feat (no breaking) -> minor 1.3.0");
const patchEntries = minorEntries.filter((e) => e.type !== "feat");
const patch = parse(await client.callTool({ name: "suggest_version", arguments: { currentVersion: "1.2.3", entries: patchEntries } }));
assert(patch.nextVersion === "1.2.4" && patch.bumpType === "patch", "no feat/breaking -> patch 1.2.4");

// 3) render_changelog: groups + order, embeds date, PR links from repoUrl.
const rendered = parse(await client.callTool({ name: "render_changelog", arguments: {
  version: "2.0.0", date: "2026-08-10", entries: parsed.entries, repoUrl: "https://github.com/acme/widgets",
} }));
const md = rendered.markdown;
console.log(md);
assert(md.includes("## [2.0.0] - 2026-08-10"), "header has version + date");
assert(md.includes("### ⚠ BREAKING CHANGES"), "breaking section present");
assert(md.indexOf("### Added") < md.indexOf("### Fixed"), "Added before Fixed (canonical order)");
assert(md.includes("[#123](https://github.com/acme/widgets/pull/123)"), "PR link built from repoUrl");
assert(md.includes("/commit/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0"), "commit link built from repoUrl");
assert(rendered.warnings.length === 0, "no warnings with valid date + repoUrl");

// 4) render_changelog warns on missing date + repoUrl, still renders.
const rendered2 = parse(await client.callTool({ name: "render_changelog", arguments: {
  version: "2.0.0", entries: parsed.entries,
} }));
assert(rendered2.warnings.some((w) => w.includes("repoUrl")), "warns on missing repoUrl");
assert(rendered2.warnings.some((w) => w.includes("date")), "warns on missing date");
assert(rendered2.markdown.includes("## [2.0.0]") && !rendered2.markdown.includes(" - "), "renders without date");
assert(rendered2.markdown.includes("#123") && !rendered2.markdown.includes("](http"), "PR rendered as plain text without repoUrl");

// 5) markdown injection in a subject is neutralized.
const evil = parse(await client.callTool({ name: "parse_commits", arguments: {
  commits: [{ hash: "0000000", message: "feat: add [click](javascript:alert(1)) <script>x</script>" }],
} }));
const evilMd = parse(await client.callTool({ name: "render_changelog", arguments: {
  version: "1.0.0", date: "2026-01-01", entries: evil.entries,
} })).markdown;
assert(!evilMd.includes("<script>"), "raw <script> neutralized");
assert(evilMd.includes("\\[click\\]"), "markdown link brackets escaped");

// 6) invalid input surfaces as MCP error, not a crash.
const badVersion = await client.callTool({ name: "suggest_version", arguments: { currentVersion: "not-a-version", entries: [] } });
assert(badVersion.isError === true, "invalid semver returns isError");

// 7) release history: save / list / get / delete, semver key round-trips.
const saved = parse(await client.callTool({ name: "save_release", arguments: { version: "2.0.0", payload: { markdown: md } } }));
assert(saved.version === "2.0.0" && saved.savedAt, "save_release returns summary");
const list = parse(await client.callTool({ name: "list_releases", arguments: {} }));
assert(list.releases.some((r) => r.version === "2.0.0"), "release listed");
const got = parse(await client.callTool({ name: "get_release", arguments: { version: "2.0.0" } }));
assert(got.version === "2.0.0" && got.payload.markdown === md, "get_release round-trips payload");
const del = parse(await client.callTool({ name: "delete_release", arguments: { version: "2.0.0" } }));
assert(del.deleted === true, "delete_release ok");
const missing = await client.callTool({ name: "get_release", arguments: { version: "2.0.0" } });
assert(missing.isError === true, "get after delete -> isError (NOT_FOUND)");

console.log("SMOKE TEST PASSED");
await client.close();

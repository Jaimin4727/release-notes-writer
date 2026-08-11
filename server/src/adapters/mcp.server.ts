import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { isPluginError } from "../errors.js";
import { parseCommits } from "../core/commit.service.js";
import { suggestVersion } from "../core/version.service.js";
import { renderChangelog } from "../core/changelog.service.js";
import type { ReleaseService } from "../core/release.service.js";
import {
  ParseCommitsInputSchema,
  RenderChangelogInputSchema,
  SaveReleaseInputSchema,
  SemverSchema,
  SuggestVersionInputSchema,
} from "../types.js";

/**
 * MCP adapter: the only file that knows about the Model Context Protocol.
 * It maps core services onto MCP tools, validates every input with zod at
 * the boundary, and converts thrown PluginErrors into MCP error results.
 * Core services never import from this file.
 */

interface ToolResult {
  [x: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

function ok(payload: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

function fail(e: unknown): ToolResult {
  const message = isPluginError(e)
    ? `[${e.code}] ${e.message}`
    : e instanceof Error
      ? `[INTERNAL] ${e.message}`
      : "[INTERNAL] Unknown error";
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Wraps a handler so any thrown error becomes a structured MCP error. */
function guarded<A>(fn: (args: A) => unknown): (args: A) => Promise<ToolResult> {
  return async (args: A) => {
    try {
      return ok(await fn(args));
    } catch (e) {
      return fail(e);
    }
  };
}

export function buildServer(releases: ReleaseService): McpServer {
  const server = new McpServer({ name: "release-notes-writer", version: "0.1.0" });

  server.registerTool(
    "parse_commits",
    {
      title: "Parse Conventional Commits",
      description:
        "Parse a list of git commits (the host runs `git log` and passes them here — the server " +
        "never shells out to git) into structured changelog entries. Detects type/scope/subject, " +
        "BREAKING changes (via `!` or a `BREAKING CHANGE:` footer), and PR numbers. " +
        "Non-conforming commits become type \"other\" with a warning and are never dropped. " +
        "Reuse the returned `entries` for suggest_version and render_changelog.",
      inputSchema: ParseCommitsInputSchema.shape,
    },
    guarded((args) => parseCommits(ParseCommitsInputSchema.parse(args))),
  );

  server.registerTool(
    "suggest_version",
    {
      title: "Suggest the next semver",
      description:
        "Given the current version and the parsed entries, deterministically suggest the next " +
        "semantic version: major if any breaking change, else minor if any feature, else patch. " +
        "Returns the next version, the bump type, and the reason. Never guess a version yourself — " +
        "use this tool's result.",
      inputSchema: SuggestVersionInputSchema.shape,
    },
    guarded((args) => suggestVersion(SuggestVersionInputSchema.parse(args))),
  );

  server.registerTool(
    "render_changelog",
    {
      title: "Render a Keep-a-Changelog section",
      description:
        "Render a Markdown changelog section (Keep a Changelog format) from parsed entries for a " +
        "given version. Groups into Added/Changed/Deprecated/Removed/Fixed/Security, lists breaking " +
        "changes, and links PRs/commits only when a valid http(s) repoUrl is given. Missing date or " +
        "repoUrl degrade to warnings rather than invented values.",
      inputSchema: RenderChangelogInputSchema.shape,
    },
    guarded((args) => renderChangelog(RenderChangelogInputSchema.parse(args))),
  );

  server.registerTool(
    "save_release",
    {
      title: "Save a release to history",
      description:
        "Persist a release payload (e.g. the rendered changelog and metadata) under its semver " +
        "version. Releases survive across sessions. Re-saving the same version overwrites it.",
      inputSchema: SaveReleaseInputSchema.shape,
    },
    guarded((args) => releases.saveRelease(SaveReleaseInputSchema.parse(args))),
  );

  server.registerTool(
    "list_releases",
    {
      title: "List saved releases",
      description: "List all releases stored in history with their version and save timestamp.",
      inputSchema: {},
    },
    guarded(() => ({ releases: releases.listReleases() })),
  );

  server.registerTool(
    "get_release",
    {
      title: "Get a saved release",
      description: "Fetch a stored release by its semver version.",
      inputSchema: { version: SemverSchema },
    },
    guarded(({ version }: { version: string }) => releases.getRelease(version)),
  );

  server.registerTool(
    "delete_release",
    {
      title: "Delete a saved release",
      description: "Delete a stored release by its semver version.",
      inputSchema: { version: SemverSchema },
    },
    guarded(({ version }: { version: string }) => releases.deleteRelease(version)),
  );

  return server;
}

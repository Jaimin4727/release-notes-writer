import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer } from "./adapters/mcp.server.js";
import { ReleaseService } from "./core/release.service.js";
import { FileStorage, MemoryStorage, type Storage } from "./ports/storage.js";

/**
 * Composition root. The only place that reads the environment and picks
 * concrete implementations for the ports.
 *
 * RELEASE_NOTES_DATA_DIR is injected by the host via .mcp.json and points
 * inside ${CLAUDE_PLUGIN_DATA}, the plugin's sandboxed persistent directory.
 * The server never touches the filesystem outside it. Without the variable
 * (e.g. when run ad hoc in tests) it falls back to in-memory storage.
 */
async function main(): Promise<void> {
  const dataDir = process.env.RELEASE_NOTES_DATA_DIR;
  const storage: Storage = dataDir ? new FileStorage(dataDir) : new MemoryStorage();

  const releases = new ReleaseService(storage);
  const server = buildServer(releases);

  // stdout is the MCP protocol channel — diagnostics go to stderr only.
  console.error(
    `[release-notes-writer] MCP server starting (storage: ${dataDir ? "file" : "memory"})`,
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[release-notes-writer] fatal:", err);
  process.exit(1);
});

import { PluginError } from "../errors.js";
import type { Storage } from "../ports/storage.js";
import {
  MAX_RELEASE_PAYLOAD_BYTES,
  MAX_RELEASES,
  SEMVER_RE,
  type ReleaseSummary,
  type SaveReleaseInput,
  type StoredRelease,
} from "../types.js";

/**
 * Storage-backed release history. The user-facing key is a semver string
 * (`1.2.0`), whose `.` and `+` characters are NOT in the on-disk allowlist
 * (`^[A-Za-z0-9:_-]{1,200}$`). We validate the version against SEMVER_RE and
 * then reversibly ENCODE it to a storage-safe key rather than loosening the
 * allowlist — the allowlist remains the sole path-traversal defense.
 */

const KEY_PREFIX = "release:";

// Reversible, collision-free encodings for the semver characters the on-disk
// allowlist forbids. A valid semver never contains `_`, so `_x_` tokens are
// unambiguous. Single underscores (not `__`) are used deliberately: FileStorage
// reserves the `__` sequence for its own `:`<->`__` filename escape, so a token
// containing `__` would be corrupted on the list()->get() round trip.
const ENCODE: Array<[string, string]> = [
  [".", "_d_"],
  ["+", "_p_"],
];

function encodeVersion(version: string): string {
  if (!SEMVER_RE.test(version)) {
    throw new PluginError("VALIDATION_ERROR", `Invalid semver: "${version}".`);
  }
  let encoded = version;
  for (const [raw, token] of ENCODE) encoded = encoded.split(raw).join(token);
  return KEY_PREFIX + encoded;
}

function decodeKey(key: string): string {
  let version = key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : key;
  for (const [raw, token] of ENCODE) version = version.split(token).join(raw);
  return version;
}

export class ReleaseService {
  constructor(private readonly storage: Storage) {}

  saveRelease(input: SaveReleaseInput): ReleaseSummary {
    const key = encodeVersion(input.version);

    // Guard the serialized payload size before persisting (§S item 1/8).
    let serialized: string;
    try {
      serialized = JSON.stringify(input.payload ?? null);
    } catch {
      throw new PluginError("VALIDATION_ERROR", "Release payload is not JSON-serializable.");
    }
    if (serialized.length > MAX_RELEASE_PAYLOAD_BYTES) {
      throw new PluginError("LIMIT_EXCEEDED", "Release payload is too large.");
    }

    // Enforce a hard ceiling on stored releases (only when adding a new one).
    if (this.storage.get<StoredRelease>(key) === undefined) {
      const count = this.storage.list(KEY_PREFIX).length;
      if (count >= MAX_RELEASES) {
        throw new PluginError("LIMIT_EXCEEDED", `At most ${MAX_RELEASES} releases may be stored.`);
      }
    }

    const record: StoredRelease = {
      version: input.version,
      payload: input.payload,
      savedAt: new Date().toISOString(),
    };
    this.storage.set(key, record);
    return { version: record.version, savedAt: record.savedAt };
  }

  listReleases(): ReleaseSummary[] {
    const summaries: ReleaseSummary[] = [];
    for (const key of this.storage.list(KEY_PREFIX)) {
      // One corrupt/oversized file must not break listing the rest (§S item 8).
      let record: StoredRelease | undefined;
      try {
        record = this.storage.get<StoredRelease>(key);
      } catch {
        continue;
      }
      if (record !== undefined) {
        summaries.push({ version: record.version, savedAt: record.savedAt });
      }
    }
    return summaries.sort((a, b) => a.version.localeCompare(b.version));
  }

  getRelease(version: string): StoredRelease {
    const record = this.storage.get<StoredRelease>(encodeVersion(version));
    if (record === undefined) {
      throw new PluginError("NOT_FOUND", `No release stored for version "${version}".`);
    }
    return record;
  }

  deleteRelease(version: string): { deleted: boolean } {
    const deleted = this.storage.delete(encodeVersion(version));
    if (!deleted) {
      throw new PluginError("NOT_FOUND", `No release stored for version "${version}".`);
    }
    return { deleted };
  }

  /** Exposed for tests: round-trips a version through the on-disk key encoding. */
  static roundTripKey(version: string): string {
    return decodeKey(encodeVersion(version));
  }
}

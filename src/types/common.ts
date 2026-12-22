/**
 * Shared identifier and timestamp primitives for ORBIT domain entities.
 *
 * Note: Exact SQLite primary key strategy (UUIDv4, ULID, or integer) and
 * storage timestamp representation remain open decisions in docs/database-schema.md
 * to be finalized before Phase 5. Representing them as opaque string aliases keeps
 * repositories decoupled from storage implementation details.
 */
export type EntityId = string;

/** ISO-8601 UTC timestamp string (e.g. "2026-12-22T05:30:00.000Z"). */
export type IsoTimestamp = string;

export interface EntityTimestamps {
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

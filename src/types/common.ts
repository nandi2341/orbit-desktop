/**
 * Shared identifier and timestamp primitives for ORBIT domain entities.
 *
 * Note: SQLite schema v1 (docs/database-schema.md) uses prefixed UUIDv4 opaque strings
 * and fixed-width UTC ISO-8601 / RFC 3339 timestamps. Representing them as opaque string
 * aliases keeps repositories decoupled from storage implementation details.
 */
export type EntityId = string;

/** ISO-8601 UTC timestamp string (e.g. "2026-12-22T05:30:00.000Z"). */
export type IsoTimestamp = string;

export interface EntityTimestamps {
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

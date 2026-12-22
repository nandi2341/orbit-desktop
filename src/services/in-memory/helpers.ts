import type { EntityId, IsoTimestamp } from '../../types/index.ts';
import { validationError } from '../errors.ts';

export type Clock = () => IsoTimestamp;
export type IdGenerator = (prefix: string) => EntityId;

export interface InMemoryAdapterOptions {
  now?: Clock;
  generateId?: IdGenerator;
}

export function createSequentialIdGenerator(): IdGenerator {
  const counters = new Map<string, number>();
  return (prefix: string) => {
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    return `${prefix}-${next}`;
  };
}

export function defaultClock(): IsoTimestamp {
  return new Date().toISOString();
}

export function cloneValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function requireNonEmptyString(
  entity: string,
  field: string,
  value: unknown,
): string {
  if (typeof value !== 'string') {
    throw validationError(entity, field, `${entity} ${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw validationError(entity, field, `${entity} ${field} must not be empty.`);
  }
  return trimmed;
}

export function normalizeStringField(
  entity: string,
  field: string,
  value: unknown,
  fallback = '',
): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') {
    throw validationError(entity, field, `${entity} ${field} must be a string.`);
  }
  return value;
}

export function validateOptionalNullableString(
  entity: string,
  field: string,
  value: unknown,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw validationError(entity, field, `${entity} ${field} must be a string or null.`);
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function assertIsoTimestamp(
  entity: string,
  field: string,
  value: unknown,
): IsoTimestamp {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw validationError(entity, field, `${entity} ${field} must be a valid ISO timestamp.`);
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    throw validationError(entity, field, `${entity} ${field} must be a valid ISO timestamp.`);
  }
  return value;
}

export function assertDateRange(
  entity: string,
  startAt: IsoTimestamp,
  endAt: IsoTimestamp,
): void {
  if (Date.parse(endAt) < Date.parse(startAt)) {
    throw validationError(
      entity,
      'endAt',
      `${entity} endAt must be greater than or equal to startAt.`,
    );
  }
}

export function deduplicateIds(ids: readonly EntityId[] | undefined): EntityId[] {
  if (!ids) return [];
  return Array.from(new Set(ids));
}

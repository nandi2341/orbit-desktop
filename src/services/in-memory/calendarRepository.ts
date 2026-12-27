import type {
  CalendarEvent,
  CalendarEventCategory,
  CalendarEventFilter,
  CreateCalendarEventInput,
  EntityId,
  RecurrenceFrequency,
  RecurrenceRule,
  UpdateCalendarEventInput,
} from '../../types/index.ts';
import { notFoundError, validationError } from '../errors.ts';
import type { CalendarRepository } from '../repositories.ts';
import {
  assertDateRange,
  assertIsoTimestamp,
  cloneValue,
  createSequentialIdGenerator,
  defaultClock,
  normalizeStringField,
  requireNonEmptyString,
  validateOptionalNullableString,
  type InMemoryAdapterOptions,
} from './helpers.ts';

const ENTITY = 'CalendarEvent';
const VALID_FREQUENCIES = new Set<RecurrenceFrequency>(['daily', 'weekly', 'monthly', 'yearly']);
const VALID_CATEGORIES = new Set<CalendarEventCategory>([
  'work',
  'meeting',
  'personal',
  'study',
  'project',
  'other',
]);

function validateCategory(
  value: CalendarEventCategory | undefined,
  fallback: CalendarEventCategory = 'work',
): CalendarEventCategory {
  if (value === undefined) return fallback;
  if (!VALID_CATEGORIES.has(value)) {
    throw validationError(ENTITY, 'category', 'Invalid calendar event category.');
  }
  return value;
}

function validateRecurrence(rule: RecurrenceRule | null | undefined): RecurrenceRule | null {
  if (rule === undefined || rule === null) return null;
  if (!VALID_FREQUENCIES.has(rule.frequency)) {
    throw validationError(ENTITY, 'recurrence.frequency', 'Invalid recurrence frequency.');
  }
  if (!Number.isInteger(rule.interval) || rule.interval < 1) {
    throw validationError(ENTITY, 'recurrence.interval', 'Recurrence interval must be >= 1.');
  }
  const until =
    rule.until !== null ? assertIsoTimestamp(ENTITY, 'recurrence.until', rule.until) : null;
  if (rule.count !== null && (!Number.isInteger(rule.count) || rule.count < 1)) {
    throw validationError(ENTITY, 'recurrence.count', 'Recurrence count must be >= 1.');
  }
  return {
    frequency: rule.frequency,
    interval: rule.interval,
    until,
    count: rule.count,
  };
}

export function createInMemoryCalendarRepository(
  options: InMemoryAdapterOptions = {},
): CalendarRepository {
  const now = options.now ?? defaultClock;
  const generateId = options.generateId ?? createSequentialIdGenerator();
  const store = new Map<EntityId, CalendarEvent>();

  return {
    async list(filter?: CalendarEventFilter): Promise<CalendarEvent[]> {
      const fromMs =
        filter?.from !== undefined
          ? Date.parse(assertIsoTimestamp(ENTITY, 'filter.from', filter.from))
          : null;
      const toMs =
        filter?.to !== undefined
          ? Date.parse(assertIsoTimestamp(ENTITY, 'filter.to', filter.to))
          : null;
      const searchTerm = filter?.search?.trim().toLowerCase();

      const items = Array.from(store.values()).filter((event) => {
        if (fromMs !== null && Date.parse(event.endAt) < fromMs) {
          return false;
        }
        if (toMs !== null && Date.parse(event.startAt) > toMs) {
          return false;
        }
        if (searchTerm) {
          const matchesTitle = event.title.toLowerCase().includes(searchTerm);
          const matchesDesc = event.description.toLowerCase().includes(searchTerm);
          const matchesLoc = event.location?.toLowerCase().includes(searchTerm) ?? false;
          const matchesLabel = event.label?.toLowerCase().includes(searchTerm) ?? false;
          if (!matchesTitle && !matchesDesc && !matchesLoc && !matchesLabel) return false;
        }
        return true;
      });

      items.sort((a, b) => {
        const startDiff = Date.parse(a.startAt) - Date.parse(b.startAt);
        if (startDiff !== 0) return startDiff;
        return a.id.localeCompare(b.id);
      });

      return items.map(cloneValue);
    },

    async getById(id: EntityId): Promise<CalendarEvent | null> {
      const event = store.get(id);
      return event ? cloneValue(event) : null;
    },

    async create(input: CreateCalendarEventInput): Promise<CalendarEvent> {
      const title = requireNonEmptyString(ENTITY, 'title', input.title);
      const description = normalizeStringField(ENTITY, 'description', input.description, '');
      const startAt = assertIsoTimestamp(ENTITY, 'startAt', input.startAt);
      const endAt = assertIsoTimestamp(ENTITY, 'endAt', input.endAt);
      assertDateRange(ENTITY, startAt, endAt);
      const location =
        validateOptionalNullableString(ENTITY, 'location', input.location) ?? null;
      const label = validateOptionalNullableString(ENTITY, 'label', input.label) ?? null;
      const category = validateCategory(input.category, 'work');
      const recurrence = validateRecurrence(input.recurrence);
      const timestamp = now();

      const event: CalendarEvent = {
        id: generateId('event'),
        title,
        description,
        startAt,
        endAt,
        allDay: Boolean(input.allDay),
        location,
        label,
        category,
        recurrence,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      store.set(event.id, event);
      return cloneValue(event);
    },

    async update(id: EntityId, input: UpdateCalendarEventInput): Promise<CalendarEvent> {
      const existing = store.get(id);
      if (!existing) throw notFoundError(ENTITY, id);

      const startAt =
        input.startAt !== undefined
          ? assertIsoTimestamp(ENTITY, 'startAt', input.startAt)
          : existing.startAt;
      const endAt =
        input.endAt !== undefined
          ? assertIsoTimestamp(ENTITY, 'endAt', input.endAt)
          : existing.endAt;
      assertDateRange(ENTITY, startAt, endAt);

      const updated: CalendarEvent = {
        ...existing,
        title:
          input.title !== undefined
            ? requireNonEmptyString(ENTITY, 'title', input.title)
            : existing.title,
        description:
          input.description !== undefined
            ? normalizeStringField(ENTITY, 'description', input.description)
            : existing.description,
        startAt,
        endAt,
        allDay: input.allDay !== undefined ? Boolean(input.allDay) : existing.allDay,
        location:
          input.location !== undefined
            ? (validateOptionalNullableString(ENTITY, 'location', input.location) ?? null)
            : existing.location,
        label:
          input.label !== undefined
            ? (validateOptionalNullableString(ENTITY, 'label', input.label) ?? null)
            : existing.label,
        category:
          input.category !== undefined
            ? validateCategory(input.category, existing.category)
            : existing.category,
        recurrence:
          input.recurrence !== undefined
            ? validateRecurrence(input.recurrence)
            : existing.recurrence,
        updatedAt: now(),
      };

      store.set(id, updated);
      return cloneValue(updated);
    },

    async delete(id: EntityId): Promise<void> {
      if (!store.delete(id)) {
        throw notFoundError(ENTITY, id);
      }
    },
  };
}

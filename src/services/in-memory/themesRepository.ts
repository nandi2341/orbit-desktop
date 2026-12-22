import type { ThemeDefinition, ThemeMode } from '../../types/index.ts';
import { conflictError, notFoundError, validationError } from '../errors.ts';
import type { ThemesRepository } from '../repositories.ts';
import { cloneValue, requireNonEmptyString } from './helpers.ts';

const ENTITY = 'ThemeDefinition';
const VALID_MODES = new Set<ThemeMode>(['dark', 'light']);

export function createInMemoryThemesRepository(
  initialThemes: readonly ThemeDefinition[] = [],
): ThemesRepository {
  const store = new Map<string, ThemeDefinition>();
  for (const theme of initialThemes) {
    store.set(theme.id, cloneValue(theme));
  }

  return {
    async list(): Promise<ThemeDefinition[]> {
      return Array.from(store.values())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(cloneValue);
    },

    async getById(id: string): Promise<ThemeDefinition | null> {
      const theme = store.get(id);
      return theme ? cloneValue(theme) : null;
    },

    async save(theme: ThemeDefinition): Promise<ThemeDefinition> {
      const id = requireNonEmptyString(ENTITY, 'id', theme.id);
      const name = requireNonEmptyString(ENTITY, 'name', theme.name);
      if (!VALID_MODES.has(theme.mode)) {
        throw validationError(ENTITY, 'mode', `Invalid theme mode "${String(theme.mode)}".`);
      }

      const existing = store.get(id);
      if (existing?.builtIn) {
        throw conflictError(ENTITY, `Built-in theme "${id}" cannot be overwritten.`, id);
      }

      const record: ThemeDefinition = {
        id,
        name,
        mode: theme.mode,
        builtIn: Boolean(theme.builtIn),
        tokens: cloneValue(theme.tokens),
      };

      store.set(id, record);
      return cloneValue(record);
    },

    async delete(id: string): Promise<void> {
      const existing = store.get(id);
      if (!existing) {
        throw notFoundError(ENTITY, id);
      }
      if (existing.builtIn) {
        throw conflictError(ENTITY, `Built-in theme "${id}" cannot be deleted.`, id);
      }
      store.delete(id);
    },
  };
}

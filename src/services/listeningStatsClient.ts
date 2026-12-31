import type {
  ListeningStatsQuery,
  ListeningStatsRange,
  ListeningStatsReport,
  ListeningStatsSourceFilter,
  ListeningStatsSummary,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

/**
 * Returns local timezone offset in the backend's UTC-offset convention:
 * positive east of UTC (e.g. +420 for UTC+07:00 WIB).
 * JavaScript's `getTimezoneOffset()` uses the inverted sign (-420 for WIB).
 */
export function getLocalTzOffsetMinutes(date: Date = new Date()): number {
  const offset = -date.getTimezoneOffset();
  return Object.is(offset, -0) ? 0 : offset;
}

export interface ListeningStatsClient {
  getSummary(
    range: ListeningStatsRange,
    sourceFilter: ListeningStatsSourceFilter,
    tzOffsetMinutes?: number,
  ): Promise<ListeningStatsSummary>;
  getStats(
    range: ListeningStatsRange,
    sourceFilter: ListeningStatsSourceFilter,
    tzOffsetMinutes?: number,
  ): Promise<ListeningStatsReport>;
}

async function call<T>(
  invoker: IpcInvoker,
  command: string,
  args: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function resolveListeningStatsQuery(
  range: ListeningStatsRange,
  sourceFilter: ListeningStatsSourceFilter,
  tzOffsetMinutes?: number,
): Required<ListeningStatsQuery> {
  return {
    range,
    sourceFilter,
    tzOffsetMinutes: tzOffsetMinutes ?? getLocalTzOffsetMinutes(),
  };
}

export function createListeningStatsClient(
  invoker: IpcInvoker = createTauriInvoker(),
): ListeningStatsClient {
  return {
    getSummary: (range, sourceFilter, tzOffsetMinutes) => {
      const args = resolveListeningStatsQuery(range, sourceFilter, tzOffsetMinutes);
      return call<ListeningStatsSummary>(invoker, 'music_get_listening_stats_summary', {
        range: args.range,
        sourceFilter: args.sourceFilter,
        tzOffsetMinutes: args.tzOffsetMinutes,
      });
    },
    getStats: (range, sourceFilter, tzOffsetMinutes) => {
      const args = resolveListeningStatsQuery(range, sourceFilter, tzOffsetMinutes);
      return call<ListeningStatsReport>(invoker, 'music_get_listening_stats', {
        range: args.range,
        sourceFilter: args.sourceFilter,
        tzOffsetMinutes: args.tzOffsetMinutes,
      });
    },
  };
}

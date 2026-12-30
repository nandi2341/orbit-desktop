import { invoke } from '@tauri-apps/api/core';
import { RepositoryError, type RepositoryErrorCode } from '../errors.ts';

export type IpcInvoker = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export interface DatabaseHealth {
  ready: boolean;
  schemaVersion: number | null;
  journalMode: string | null;
  errorCode: string | null;
  message: string | null;
}

export interface BackupSummary {
  createdAt: string;
  schemaVersion: number;
  sizeBytes: number;
}

export interface DatabaseClient {
  getHealth(): Promise<DatabaseHealth>;
  createBackup(): Promise<BackupSummary>;
}

const VALID_ERROR_CODES = new Set<RepositoryErrorCode>([
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'CONFLICT',
  'STORAGE_ERROR',
  'UNSUPPORTED_FORMAT',
  'FILE_UNAVAILABLE',
  'AUDIO_DEVICE_ERROR',
  'AUDIO_DECODE_ERROR',
]);

/**
 * Detects whether ORBIT is running inside the Tauri desktop WebView runtime
 * versus a standalone browser preview or Node test environment.
 */
export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ === 'object' &&
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ !== null
  );
}

/**
 * Maps a structured Rust `AppError` payload (or unexpected IPC error) into the
 * canonical `RepositoryError` without exposing raw internal paths or SQL text.
 */
export function mapIpcError(err: unknown): RepositoryError {
  if (err instanceof RepositoryError) {
    return err;
  }

  if (typeof err === 'object' && err !== null) {
    const candidate = err as Record<string, unknown>;
    const rawCode = candidate.code;
    const rawMessage = candidate.message;

    if (
      typeof rawCode === 'string' &&
      VALID_ERROR_CODES.has(rawCode as RepositoryErrorCode) &&
      typeof rawMessage === 'string' &&
      rawMessage.trim().length > 0
    ) {
      return new RepositoryError(rawCode as RepositoryErrorCode, rawMessage, {
        entity: typeof candidate.entity === 'string' ? candidate.entity : undefined,
        field: typeof candidate.field === 'string' ? candidate.field : undefined,
        details: typeof candidate.details === 'string' ? candidate.details : undefined,
      });
    }
  }

  if (typeof err === 'string' && err.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(err);
      if (typeof parsed === 'object' && parsed !== null) {
        return mapIpcError(parsed);
      }
    } catch {
      // Fall through to sanitized generic storage error.
    }
  }

  return new RepositoryError(
    'STORAGE_ERROR',
    'A local storage error occurred. Please try again.',
  );
}

export function createTauriInvoker(): IpcInvoker {
  return async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    try {
      return await invoke<T>(command, args);
    } catch (err) {
      throw mapIpcError(err);
    }
  };
}

export function createDatabaseClient(invoker: IpcInvoker): DatabaseClient {
  return {
    getHealth: () => invoker<DatabaseHealth>('get_database_health'),
    createBackup: () => invoker<BackupSummary>('create_database_backup'),
  };
}

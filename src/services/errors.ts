export type RepositoryErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'STORAGE_ERROR'
  | 'UNSUPPORTED_FORMAT'
  | 'FILE_UNAVAILABLE'
  | 'AUDIO_DEVICE_ERROR'
  | 'AUDIO_DECODE_ERROR';

export interface RepositoryErrorOptions {
  entity?: string;
  field?: string;
  details?: string;
}

/**
 * Structured error returned across repository boundaries.
 * Maps Rust/SQLite IPC errors cleanly into the same structured shape
 * without leaking raw SQL or internal stack traces to the WebView.
 */
export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;
  readonly entity?: string;
  readonly field?: string;
  readonly details?: string;

  constructor(code: RepositoryErrorCode, message: string, options: RepositoryErrorOptions = {}) {
    super(message);
    this.name = 'RepositoryError';
    this.code = code;
    this.entity = options.entity;
    this.field = options.field;
    this.details = options.details;
  }
}

export function notFoundError(entity: string, id: string): RepositoryError {
  return new RepositoryError('NOT_FOUND', `${entity} "${id}" was not found.`, {
    entity,
    details: id,
  });
}

export function validationError(
  entity: string,
  field: string,
  message: string,
): RepositoryError {
  return new RepositoryError('VALIDATION_ERROR', message, { entity, field });
}

export function conflictError(entity: string, message: string, details?: string): RepositoryError {
  return new RepositoryError('CONFLICT', message, { entity, details });
}

export function isRepositoryError(value: unknown): value is RepositoryError {
  return value instanceof RepositoryError;
}

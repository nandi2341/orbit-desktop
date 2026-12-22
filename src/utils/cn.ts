/**
 * Tiny zero-dependency class name joiner.
 * Keeps UI components lightweight without extra runtime dependencies.
 */
export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

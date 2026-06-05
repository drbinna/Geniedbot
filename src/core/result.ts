import type { ListResult } from './types.js';

/**
 * Tiny helpers used by adapters to build ListResult shapes.
 */

export function listResult<T>(items: T[], nextCursor?: string): ListResult<T> {
  return nextCursor ? { items, nextCursor } : { items };
}

export function clampLimit(limit: number | undefined, def: number, max: number): number {
  if (!limit || limit <= 0) return def;
  return Math.min(limit, max);
}

/** Normalize a status filter into a comma-joined string for query params. */
export function joinStatusFilter(
  status: string | string[] | undefined,
): string | undefined {
  if (!status) return undefined;
  return Array.isArray(status) ? status.join(',') : status;
}

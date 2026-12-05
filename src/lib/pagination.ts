/**
 * Turns ?page=&pageSize= from the URL into safe database paging values.
 * Anything missing, negative, non-numeric or huge falls back to safe defaults,
 * so a crafted URL can never ask the database for thousands of rows.
 */
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export type PageParams = { page: number; pageSize: number; skip: number; take: number };

function toPositiveInt(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

export function parsePageParams(searchParams: Record<string, string | string[] | undefined>): PageParams {
  const page = toPositiveInt(searchParams.page) ?? 1;
  const pageSize = Math.min(toPositiveInt(searchParams.pageSize) ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

/** Trimmed search text, at most 100 characters; empty becomes undefined. */
export function parseSearchQuery(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const q = raw?.trim().slice(0, 100);
  return q ? q : undefined;
}

export function totalPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

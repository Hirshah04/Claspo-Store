export const DEFAULT_PAGE_SIZE = 10

export interface PaginationMeta {
  page: number
  limit: number
  total: number
  totalPages: number
  startIndex: number
  endIndex: number
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  defaultLimit = DEFAULT_PAGE_SIZE
): { page: number; limit: number } {
  const rawPage = parseInt(searchParams.get("page") || "1", 10)
  const rawLimit = parseInt(searchParams.get("limit") || String(defaultLimit), 10)
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, rawLimit) : defaultLimit
  return { page, limit }
}

export function buildPaginationMeta(
  total: number,
  page: number,
  limit = DEFAULT_PAGE_SIZE
): PaginationMeta {
  const safeLimit = Math.max(1, limit)
  const totalPages = Math.max(1, Math.ceil(total / safeLimit))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const start = (safePage - 1) * safeLimit
  const end = Math.min(start + safeLimit, total)

  return {
    page: safePage,
    limit: safeLimit,
    total,
    totalPages,
    startIndex: total === 0 ? 0 : start + 1,
    endIndex: end,
  }
}

export function paginateItems<T>(
  items: T[],
  page: number,
  limit = DEFAULT_PAGE_SIZE
): { items: T[]; pagination: PaginationMeta } {
  const pagination = buildPaginationMeta(items.length, page, limit)
  const start = (pagination.page - 1) * pagination.limit
  return {
    items: items.slice(start, start + pagination.limit),
    pagination,
  }
}

export function sortByDateDesc<T>(
  items: T[],
  getDate: (item: T) => string | undefined | null
): T[] {
  return [...items].sort((a, b) => {
    const ta = new Date(getDate(a) || 0).getTime()
    const tb = new Date(getDate(b) || 0).getTime()
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta)
  })
}

/**
 * @file lib/navigation-history.ts
 * @description Utilities for tracking customer navigation history in sessionStorage
 * and computing safe customer-side back destinations with sensible fallbacks.
 */

const STORAGE_KEY = "claspo_customer_nav_history"
const MAX_HISTORY_LENGTH = 15

/**
 * Checks whether a pathname is an allowed customer-side route.
 * Excludes:
 * - Private product manager portal (/secure-product-manager, /secure-product-login)
 * - API routes (/api/*)
 * - NextAuth auth callback/signin internal pages
 * - External URLs
 */
export function isAllowedCustomerPath(urlOrPath: string): boolean {
  if (!urlOrPath || typeof urlOrPath !== "string") return false

  let path = urlOrPath.trim()

  // Handle absolute URLs matching current origin
  if (path.startsWith("http://") || path.startsWith("https://")) {
    try {
      const parsed = new URL(path)
      if (typeof window !== "undefined" && parsed.origin !== window.location.origin) {
        return false
      }
      path = parsed.pathname + parsed.search
    } catch {
      return false
    }
  }

  // Must be relative path starting with /
  if (!path.startsWith("/")) return false

  const cleanPath = path.toLowerCase()

  // Disallow portal and internal routes
  if (
    cleanPath.startsWith("/secure-product-manager") ||
    cleanPath.startsWith("/secure-product-login") ||
    cleanPath.startsWith("/api/") ||
    cleanPath.startsWith("/_next/")
  ) {
    return false
  }

  return true
}

/**
 * Push current route into session storage history.
 * Called automatically by StoreNavigationTracker on route changes.
 */
export function recordCustomerNavigation(currentPathWithSearch: string): void {
  if (typeof window === "undefined") return
  if (!isAllowedCustomerPath(currentPathWithSearch)) return

  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    let history: string[] = raw ? JSON.parse(raw) : []
    if (!Array.isArray(history)) history = []

    // Don't record consecutive identical paths
    if (history.length > 0 && history[history.length - 1] === currentPathWithSearch) {
      return
    }

    history.push(currentPathWithSearch)
    if (history.length > MAX_HISTORY_LENGTH) {
      history = history.slice(-MAX_HISTORY_LENGTH)
    }

    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(history))
  } catch {
    // sessionStorage quota or security restriction
  }
}

/**
 * Pop the previous valid customer page before currentPath.
 */
export function getPreviousCustomerPath(currentPathWithSearch: string): string | null {
  if (typeof window === "undefined") return null

  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    let history: string[] = JSON.parse(raw)
    if (!Array.isArray(history) || history.length === 0) return null

    // Look backwards from end for an entry that is different from currentPathWithSearch
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i]
      if (entry && entry !== currentPathWithSearch && isAllowedCustomerPath(entry)) {
        return entry
      }
    }
  } catch {}

  return null
}

/**
 * Clear customer navigation history from sessionStorage (e.g. on logout).
 */
export function clearCustomerNavigation(): void {
  if (typeof window === "undefined") return
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {}
}

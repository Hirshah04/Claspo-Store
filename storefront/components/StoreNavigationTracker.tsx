"use client"

import { useEffect, useRef } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useSession, getSession } from "next-auth/react"
import { recordCustomerNavigation } from "@/lib/navigation-history"
import {
  recordDeviceActivity,
  setupCrossTabLogoutListener,
  type DeviceActivityType,
} from "@/lib/device-activity"

function resolveDeviceActivityType(pathname: string): {
  type: DeviceActivityType
  metadata?: Record<string, string>
} {
  if (pathname === "/") {
    return { type: "OPENED_HOME" }
  }
  if (pathname === "/products" || pathname === "/shop") {
    return { type: "OPENED_CATALOG" }
  }
  if (pathname.startsWith("/products/")) {
    const handle = pathname.replace(/^\/products\//, "").split("/")[0] || ""
    return {
      type: "VIEWED_PRODUCT_DETAIL",
      metadata: { handle },
    }
  }
  if (pathname === "/cart") {
    return { type: "OPENED_CART" }
  }
  if (pathname === "/wishlist") {
    return { type: "OPENED_WISHLIST" }
  }
  if (pathname === "/account" || pathname === "/profile") {
    return { type: "OPENED_PROFILE" }
  }
  if (pathname === "/checkout") {
    return { type: "OPENED_CHECKOUT" }
  }
  return { type: "PAGE_NAVIGATION" }
}

export default function StoreNavigationTracker() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { data: session, update } = useSession()
  const lastRecordedRef = useRef<string>("")

  // Re-validate session on browser Back/Forward cache (bfcache) restore
  useEffect(() => {
    const PROTECTED_PREFIXES = ["/account", "/checkout", "/track-order", "/wallet", "/profile"]
    const handlePageShow = async (e: PageTransitionEvent) => {
      if (!e.persisted) return
      const freshSession = await getSession()
      void update()
      const currentPath = window.location.pathname || "/"
      if (!freshSession?.user && PROTECTED_PREFIXES.some((p) => currentPath.startsWith(p))) {
        window.location.replace(`/login?callbackUrl=${encodeURIComponent(currentPath)}`)
      }
    }
    window.addEventListener("pageshow", handlePageShow)
    return () => window.removeEventListener("pageshow", handlePageShow)
  }, [update])

  // Setup cross-tab sync listener to clear local device activity cache on logout
  useEffect(() => {
    const cleanup = setupCrossTabLogoutListener()
    return cleanup
  }, [])

  useEffect(() => {
    if (!pathname) return
    const queryString = searchParams ? searchParams.toString() : ""
    const fullUrl = queryString ? `${pathname}?${queryString}` : pathname

    if (fullUrl !== lastRecordedRef.current) {
      lastRecordedRef.current = fullUrl

      // 1. In-app navigation history stack (for Back buttons)
      recordCustomerNavigation(fullUrl)

      // 2. Local device activity caching (IndexedDB only, never sent to server/sheets)
      const userId = (session?.user as any)?.id || session?.user?.email?.toLowerCase() || "guest"
      const { type, metadata } = resolveDeviceActivityType(pathname)
      const meta = {
        ...(metadata || {}),
        ...(queryString ? { query: queryString } : {}),
      }
      void recordDeviceActivity(type, pathname, meta, userId)

      // 3. Server-side anonymous visit tracking (excludes PM routes)
      if (
        !pathname.startsWith("/secure-product-manager") &&
        !pathname.startsWith("/secure-product-login")
      ) {
        void fetch("/api/analytics/visit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ page: pathname }),
          keepalive: true,
        }).catch(() => {})
      }
    }
  }, [pathname, searchParams, session])

  return null
}

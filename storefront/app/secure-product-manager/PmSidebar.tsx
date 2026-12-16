"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import LogoutButton from "./LogoutButton"
import PmNotificationBell from "./PmNotificationBell"
import { canAccessPMPath, getPMRoleLabel, type PMRole } from "@/lib/pm-roles"

interface PmSidebarProps {
  userEmail: string
  userRoles: PMRole[]
  initialProcessingCount?: number
}

const ORDER_PROCESSING_HREF = "/secure-product-manager/order-tracking"

const NAV_ITEMS = [
  {
    href: "/secure-product-manager",
    label: "Dashboard",
    exact: true,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/products",
    label: "All Products",
    exact: true,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
        <line x1="3" y1="6" x2="21" y2="6" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/products/add",
    label: "Add New Product",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="16" />
        <line x1="8" y1="12" x2="16" y2="12" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/reviews",
    label: "Reviews",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/order-tracking",
    label: "Order Processing",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="1" y="3" width="15" height="13" />
        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
        <circle cx="5.5" cy="18.5" r="2.5" />
        <circle cx="18.5" cy="18.5" r="2.5" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/returns",
    label: "Return Orders",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/cancel-orders",
    label: "Cancel Orders",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="10" />
        <line x1="15" y1="9" x2="9" y2="15" />
        <line x1="9" y1="9" x2="15" y2="15" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/blogs",
    label: "Blogs",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/coupons",
    label: "Coupons",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
        <line x1="7" y1="7" x2="7.01" y2="7" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/notifications",
    label: "Notifications",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    ),
  },
  {
    href: "/secure-product-manager/users",
    label: "Users & Roles",
    exact: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
]

export default function PmSidebar({
  userEmail,
  userRoles,
  initialProcessingCount = 0,
}: PmSidebarProps) {
  const pathname = usePathname()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [processingCount, setProcessingCount] = useState(initialProcessingCount)
  const canViewOrders = canAccessPMPath(userRoles, ORDER_PROCESSING_HREF)

  const fetchProcessingCount = useCallback(async () => {
    if (!canViewOrders) return
    try {
      const res = await fetch("/api/product-manager/orders/processing-count", {
        cache: "no-store",
      })
      if (!res.ok) return
      const data = await res.json()
      if (typeof data.count === "number" && Number.isFinite(data.count)) {
        setProcessingCount(Math.max(0, data.count))
      }
    } catch {
      // ignore transient polling errors
    }
  }, [canViewOrders])

  useEffect(() => {
    if (!canViewOrders) return
    void fetchProcessingCount()

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchProcessingCount()
      }
    }, 30000)

    const onFocus = () => void fetchProcessingCount()
    const onOrdersUpdated = (e: Event) => {
      const delta = (e as CustomEvent<{ delta?: number }>).detail?.delta
      if (typeof delta === "number" && Number.isFinite(delta) && delta !== 0) {
        setProcessingCount((prev) => Math.max(0, prev + delta))
      }
      void fetchProcessingCount()
    }

    window.addEventListener("focus", onFocus)
    window.addEventListener("pm-orders-updated", onOrdersUpdated)
    return () => {
      clearInterval(interval)
      window.removeEventListener("focus", onFocus)
      window.removeEventListener("pm-orders-updated", onOrdersUpdated)
    }
  }, [canViewOrders, fetchProcessingCount])

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!mobileOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [mobileOpen])

  const isActive = (href: string, exact: boolean) => {
    if (exact) return pathname === href
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  return (
    <>
      {/* Mobile Topbar */}
      <header className="pm-mobile-topbar">
        <div className="pm-mobile-brand">
          <div style={{ position: "relative", width: 96, height: 28 }}>
            <Image
              src="/images/claspo-latest-logo-white.png"
              alt="CLASPO"
              fill
              style={{ objectFit: "contain" }}
              unoptimized
            />
          </div>
          <span className="pm-sidebar-tag">Portal</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <PmNotificationBell variant="mobile" />
          <button
            type="button"
            className="pm-mobile-menu-btn"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="pm-sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar (desktop sticky + mobile slide-out drawer) */}
      <aside className={`pm-sidebar${mobileOpen ? " is-open" : ""}`}>
        <div className="pm-sidebar-header">
          <div style={{ position: "relative", width: 110, height: 32 }}>
            <Image
              src="/images/claspo-latest-logo-white.png"
              alt="CLASPO"
              fill
              style={{ objectFit: "contain" }}
              unoptimized
            />
          </div>
          <span className="pm-sidebar-tag">Portal</span>
        </div>

        <nav className="pm-sidebar-nav" aria-label="Product Management Navigation">
          {NAV_ITEMS.filter((item) => canAccessPMPath(userRoles, item.href)).map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`pm-nav-link${isActive(item.href, item.exact) ? " active" : ""}`}
              onClick={() => setMobileOpen(false)}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="pm-sidebar-footer">
          <div style={{ marginBottom: 12, padding: "0 4px" }}>
            <div style={{ fontSize: 11, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: "0.05em" }}>
              Logged in as
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#F3F4F6", wordBreak: "break-all" }}>
              {userEmail}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
              {userRoles.map((role) => (
                <span
                  key={role}
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "2px 7px",
                    borderRadius: 999,
                    background: "rgba(243, 107, 18, 0.2)",
                    color: "#FDBA74",
                    border: "1px solid rgba(243, 107, 18, 0.4)",
                  }}
                >
                  {getPMRoleLabel(role)}
                </span>
              ))}
            </div>
          </div>
          <LogoutButton />
        </div>
      </aside>
    </>
  )
}

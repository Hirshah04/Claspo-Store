"use client"

import { useCallback } from "react"
import { useRouter, usePathname } from "next/navigation"
import { getPreviousCustomerPath, isAllowedCustomerPath } from "@/lib/navigation-history"

interface BackButtonProps {
  /**
   * Sensible fallback route if no in-app customer history entry exists:
   * - Product Detail -> "/products"
   * - Cart -> "/"
   * - Wishlist -> "/"
   * - Checkout -> "/cart"
   * - Profile / Account -> "/"
   */
  fallbackRoute: string
  label?: string
  className?: string
  style?: React.CSSProperties
}

export default function BackButton({
  fallbackRoute,
  label = "Back",
  className = "",
  style = {},
}: BackButtonProps) {
  const router = useRouter()
  const pathname = usePathname()

  const handleBack = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()

      const currentSearch = typeof window !== "undefined" ? window.location.search : ""
      const currentUrl = currentSearch ? `${pathname}${currentSearch}` : pathname
      const prevCustomerPath = getPreviousCustomerPath(currentUrl)

      // 1. If we have a tracked previous customer-side path
      if (prevCustomerPath && isAllowedCustomerPath(prevCustomerPath)) {
        if (typeof window !== "undefined" && window.history.length > 1) {
          router.back()
          return
        }
        router.push(prevCustomerPath)
        return
      }

      // 2. Check document.referrer if it belongs to current site and is an allowed customer path
      if (typeof document !== "undefined" && document.referrer) {
        try {
          const referrerUrl = new URL(document.referrer)
          if (
            referrerUrl.origin === window.location.origin &&
            isAllowedCustomerPath(referrerUrl.pathname + referrerUrl.search) &&
            (referrerUrl.pathname !== pathname || referrerUrl.search !== currentSearch)
          ) {
            if (window.history.length > 1) {
              router.back()
              return
            }
            router.push(referrerUrl.pathname + referrerUrl.search)
            return
          }
        } catch {}
      }

      // 3. Fallback to sensible specified customer route
      router.push(fallbackRoute)
    },
    [router, pathname, fallbackRoute]
  )

  return (
    <button
      type="button"
      onClick={handleBack}
      className={`claspo-back-btn ${className}`}
      aria-label={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "8px 14px",
        borderRadius: 8,
        border: "1px solid #E5E7EB",
        background: "#FFFFFF",
        color: "#17191C",
        fontSize: 13.5,
        fontWeight: 700,
        fontFamily: "var(--font-dm-sans), sans-serif",
        cursor: "pointer",
        transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
        boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
        ...style,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = "#F36B12"
        e.currentTarget.style.color = "#F36B12"
        e.currentTarget.style.background = "#FFF8F3"
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = "#E5E7EB"
        e.currentTarget.style.color = "#17191C"
        e.currentTarget.style.background = "#FFFFFF"
      }}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flexShrink: 0 }}
      >
        <line x1="19" y1="12" x2="5" y2="12" />
        <polyline points="12 19 5 12 12 5" />
      </svg>
      <span>{label}</span>
    </button>
  )
}

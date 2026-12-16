"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { PmNotificationRecord } from "@/lib/sheets"

function formatIstNotificationTime(iso: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })} IST`
}

function getNotificationTargetHref(n: PmNotificationRecord): string {
  if (n.type === "CANCELLATION_REQUESTED") {
    return "/secure-product-manager/returns"
  }
  return n.orderId
    ? `/secure-product-manager/orders/${encodeURIComponent(n.orderId)}`
    : "/secure-product-manager/orders"
}

export default function PmNotificationBell({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState<PmNotificationRecord[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const fetchNotifications = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true)
    try {
      const res = await fetch("/api/product-manager/notifications?limit=10", {
        cache: "no-store",
      })
      if (!res.ok) return
      const data = await res.json()
      setNotifications(data.notifications || [])
      setUnreadCount(Number(data.unreadCount) || 0)
    } catch {
      // ignore transient polling errors
    } finally {
      if (showSpinner) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchNotifications(true)
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchNotifications(false)
      }
    }, 30000)

    const onFocus = () => void fetchNotifications(false)
    const onCustomRefresh = () => void fetchNotifications(false)
    window.addEventListener("focus", onFocus)
    window.addEventListener("pm-notifications-updated", onCustomRefresh)

    return () => {
      clearInterval(interval)
      window.removeEventListener("focus", onFocus)
      window.removeEventListener("pm-notifications-updated", onCustomRefresh)
    }
  }, [fetchNotifications])

  useEffect(() => {
    if (!open) return
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onOutsideClick)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("mousedown", onOutsideClick)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const handleToggleRead = async (
    e: React.MouseEvent,
    n: PmNotificationRecord,
    nextRead: boolean
  ) => {
    e.stopPropagation()
    setNotifications((prev) =>
      prev.map((item) =>
        item.notificationId === n.notificationId ? { ...item, isRead: nextRead } : item
      )
    )
    setUnreadCount((prev) => Math.max(0, prev + (nextRead ? -1 : 1)))
    await fetch("/api/product-manager/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: n.notificationId, isRead: nextRead }),
    }).catch(() => {})
    window.dispatchEvent(new Event("pm-notifications-updated"))
  }

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
    setUnreadCount(0)
    await fetch("/api/product-manager/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_all_read" }),
    }).catch(() => {})
    window.dispatchEvent(new Event("pm-notifications-updated"))
  }

  const handleNotificationClick = async (n: PmNotificationRecord) => {
    if (!n.isRead) {
      setNotifications((prev) =>
        prev.map((item) =>
          item.notificationId === n.notificationId ? { ...item, isRead: true } : item
        )
      )
      setUnreadCount((prev) => Math.max(0, prev - 1))
      await fetch("/api/product-manager/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: n.notificationId, isRead: true }),
      }).catch(() => {})
      window.dispatchEvent(new Event("pm-notifications-updated"))
    }
    setOpen(false)
    router.push(getNotificationTargetHref(n))
  }

  const isMobile = variant === "mobile"

  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) void fetchNotifications(false)
        }}
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: isMobile ? 38 : 40,
          height: isMobile ? 38 : 40,
          borderRadius: 10,
          border: isMobile ? "1px solid rgba(255,255,255,0.2)" : "1px solid #E5E7EB",
          background: isMobile ? "rgba(255,255,255,0.08)" : "#FFFFFF",
          color: isMobile ? "#FFFFFF" : "#17191C",
          cursor: "pointer",
          boxShadow: isMobile ? "none" : "0 1px 3px rgba(0,0,0,0.06)",
        }}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span
            style={{
              position: "absolute",
              top: -5,
              right: -5,
              minWidth: 18,
              height: 18,
              padding: "0 5px",
              borderRadius: 9999,
              background: "#F36B12",
              color: "#FFFFFF",
              fontSize: 11,
              fontWeight: 800,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              border: "2px solid #FFFFFF",
              lineHeight: 1,
            }}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="PM Notifications"
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            width: "min(380px, calc(100vw - 24px))",
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: 14,
            boxShadow: "0 16px 40px rgba(0,0,0,0.16)",
            zIndex: 1200,
            overflow: "hidden",
            color: "#17191C",
          }}
        >
          <div
            style={{
              padding: "12px 16px",
              borderBottom: "1px solid #F3F4F6",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              background: "#FAFAFA",
            }}
          >
            <div style={{ fontWeight: 800, fontSize: 14 }}>
              Notifications {unreadCount > 0 ? `(${unreadCount} unread)` : ""}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#F36B12",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Mark All as Read
              </button>
            )}
          </div>

          <div style={{ maxHeight: 360, overflowY: "auto" }}>
            {loading && notifications.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: "#6B7280" }}>
                Loading notifications…
              </div>
            ) : notifications.length === 0 ? (
              <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: "#6B7280" }}>
                No notifications yet.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.notificationId}
                  onClick={() => void handleNotificationClick(n)}
                  style={{
                    padding: "12px 16px",
                    borderBottom: "1px solid #F3F4F6",
                    background: n.isRead ? "#FFFFFF" : "#FFF8F3",
                    cursor: "pointer",
                    display: "flex",
                    gap: 10,
                    alignItems: "flex-start",
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: n.isRead ? "transparent" : "#F36B12",
                      marginTop: 6,
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: "#17191C" }}>
                        {n.title}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => void handleToggleRead(e, n, !n.isRead)}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: "#6B7280",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        {n.isRead ? "Mark Unread" : "Mark Read"}
                      </button>
                    </div>
                    <div style={{ fontSize: 12.5, color: "#4B5563", marginTop: 3, lineHeight: 1.45 }}>
                      {n.message}
                    </div>
                    <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 5, display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontFamily: "monospace" }}>{n.orderId}</span>
                      <span>{formatIstNotificationTime(n.createdAt)}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div
            style={{
              padding: "10px 16px",
              borderTop: "1px solid #F3F4F6",
              background: "#FAFAFA",
              textAlign: "center",
            }}
          >
            <Link
              href="/secure-product-manager/notifications"
              onClick={() => setOpen(false)}
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: "#F36B12",
                textDecoration: "none",
              }}
            >
              View All Notifications &rarr;
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

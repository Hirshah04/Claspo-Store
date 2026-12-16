"use client"

import { useState, useEffect, useCallback } from "react"
import { useRouter } from "next/navigation"
import type { PmNotificationRecord } from "@/lib/sheets"

function formatIstFull(iso: string): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })} IST`
}

function getNotificationHref(n: PmNotificationRecord): string {
  if (n.type === "CANCELLATION_REQUESTED") {
    return "/secure-product-manager/returns"
  }
  return n.orderId
    ? `/secure-product-manager/orders/${encodeURIComponent(n.orderId)}`
    : "/secure-product-manager/orders"
}

export default function NotificationsClient() {
  const router = useRouter()
  const [notifications, setNotifications] = useState<PmNotificationRecord[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)

  const loadNotifications = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await fetch("/api/product-manager/notifications", { cache: "no-store" })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || "Failed to load notifications")
      } else {
        setNotifications(data.notifications || [])
        setUnreadCount(Number(data.unreadCount) || 0)
      }
    } catch {
      setError("Network error while loading notifications.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadNotifications()
    const onUpdated = () => void loadNotifications()
    window.addEventListener("pm-notifications-updated", onUpdated)
    return () => window.removeEventListener("pm-notifications-updated", onUpdated)
  }, [loadNotifications])

  const handleMarkAllRead = async () => {
    await fetch("/api/product-manager/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_all_read" }),
    })
    window.dispatchEvent(new Event("pm-notifications-updated"))
    await loadNotifications()
  }

  const handleToggleRead = async (n: PmNotificationRecord, nextRead: boolean) => {
    setBusyId(n.notificationId)
    try {
      await fetch("/api/product-manager/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: n.notificationId, isRead: nextRead }),
      })
      window.dispatchEvent(new Event("pm-notifications-updated"))
      await loadNotifications()
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (notificationId: string) => {
    setBusyId(notificationId)
    try {
      await fetch(
        `/api/product-manager/notifications?notificationId=${encodeURIComponent(notificationId)}`,
        { method: "DELETE" }
      )
      window.dispatchEvent(new Event("pm-notifications-updated"))
      await loadNotifications()
    } finally {
      setBusyId(null)
    }
  }

  const handleOpenNotification = async (n: PmNotificationRecord) => {
    if (!n.isRead) {
      await fetch("/api/product-manager/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: n.notificationId, isRead: true }),
      }).catch(() => {})
      window.dispatchEvent(new Event("pm-notifications-updated"))
    }
    router.push(getNotificationHref(n))
  }

  const filtered = notifications.filter((n) => {
    if (filter === "unread") return !n.isRead
    if (filter === "read") return n.isRead
    return true
  })

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 14,
          marginBottom: 22,
        }}
      >
        <div>
          <h1 className="pm-page-title">Notifications</h1>
          <p style={{ fontSize: 14, color: "#6B7280", marginTop: 4, marginBottom: 0 }}>
            Real-time order placement and cancellation alerts ({unreadCount} unread).
          </p>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            className="pm-btn pm-btn-secondary"
            onClick={() => void loadNotifications()}
          >
            Refresh
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              className="pm-btn pm-btn-primary"
              onClick={handleMarkAllRead}
            >
              Mark All as Read
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="pm-card" style={{ padding: "12px 16px", marginBottom: 18, display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(
          [
            { key: "all", label: `All (${notifications.length})` },
            { key: "unread", label: `Unread (${unreadCount})` },
            { key: "read", label: `Read (${notifications.length - unreadCount})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`pm-btn ${filter === tab.key ? "pm-btn-primary" : "pm-btn-secondary"}`}
            style={{ padding: "7px 14px", fontSize: 13, borderRadius: 9999 }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="pm-card" style={{ padding: 36, textAlign: "center", color: "#6B7280" }}>
          Loading notifications...
        </div>
      ) : error ? (
        <div className="pm-card" style={{ padding: 24, color: "#DC2626", fontWeight: 600 }}>
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="pm-card" style={{ padding: 36, textAlign: "center", color: "#6B7280" }}>
          No notifications found in this view.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {filtered.map((n) => (
            <div
              key={n.notificationId}
              className="pm-card"
              style={{
                padding: 16,
                background: n.isRead ? "#FFFFFF" : "#FFF8F3",
                borderColor: n.isRead ? "#E5E7EB" : "#FED7AA",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 14,
              }}
            >
              <div
                onClick={() => void handleOpenNotification(n)}
                style={{ flex: "1 1 320px", cursor: "pointer" }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: "2px 8px",
                      borderRadius: 9999,
                      background: n.isRead ? "#F3F4F6" : "#F36B12",
                      color: n.isRead ? "#6B7280" : "#FFFFFF",
                    }}
                  >
                    {n.isRead ? "Read" : "Unread"}
                  </span>
                  <span style={{ fontSize: 15, fontWeight: 800, color: "#17191C" }}>
                    {n.title}
                  </span>
                  <span style={{ fontFamily: "monospace", fontSize: 12.5, color: "#F36B12", fontWeight: 700 }}>
                    {n.orderId}
                  </span>
                </div>
                <div style={{ fontSize: 13.5, color: "#374151", lineHeight: 1.5 }}>
                  {n.message}
                </div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                  {formatIstFull(n.createdAt)}
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="pm-btn pm-btn-secondary"
                  disabled={busyId === n.notificationId}
                  style={{ padding: "6px 12px", fontSize: 12.5 }}
                  onClick={() => void handleOpenNotification(n)}
                >
                  View Order
                </button>
                <button
                  type="button"
                  className="pm-btn pm-btn-secondary"
                  disabled={busyId === n.notificationId}
                  style={{ padding: "6px 12px", fontSize: 12.5 }}
                  onClick={() => void handleToggleRead(n, !n.isRead)}
                >
                  {n.isRead ? "Mark as Unread" : "Mark as Read"}
                </button>
                <button
                  type="button"
                  className="pm-btn pm-btn-secondary"
                  disabled={busyId === n.notificationId}
                  style={{ padding: "6px 12px", fontSize: 12.5, color: "#DC2626", borderColor: "#FECACA" }}
                  onClick={() => void handleDelete(n.notificationId)}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

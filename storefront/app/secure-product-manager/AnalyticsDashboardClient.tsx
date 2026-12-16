"use client"

import { useState, useEffect, useCallback } from "react"
import { formatPrice } from "@/lib/format"
import { getISTDateKey } from "@/lib/ist"
import type {
  AnalyticsMetricKey,
  TodayAnalyticsDetailsResponse,
  TodayBusinessAnalytics,
} from "@/lib/sheets"

interface AnalyticsDashboardClientProps {
  initialAnalytics: TodayBusinessAnalytics
}

interface StatCardConfig {
  key: AnalyticsMetricKey
  label: string
  sublabel: string
  value: string | number
  accent: string
  bg: string
  icon: React.ReactNode
}

interface ColumnDef {
  key: string
  label: string
  isCurrency?: boolean
  isBadge?: boolean
}

const TABLE_COLUMNS: Record<AnalyticsMetricKey, { title: string; columns: ColumnDef[] }> = {
  totalOrders: {
    title: "Total Orders Today",
    columns: [
      { key: "orderId", label: "Order ID" },
      { key: "customerName", label: "Customer Name" },
      { key: "orderDate", label: "Order Date" },
      { key: "orderStatus", label: "Order Status", isBadge: true },
      { key: "orderAmount", label: "Order Amount", isCurrency: true },
    ],
  },
  successfulPayments: {
    title: "Successful Payments Today",
    columns: [
      { key: "paymentId", label: "Payment / Transaction ID" },
      { key: "orderId", label: "Order ID" },
      { key: "customerName", label: "Customer Name" },
      { key: "paymentAmount", label: "Payment Amount", isCurrency: true },
      { key: "paymentStatus", label: "Payment Status", isBadge: true },
      { key: "paymentDate", label: "Payment Date" },
    ],
  },
  pendingOrders: {
    title: "Pending Orders Today",
    columns: [
      { key: "orderId", label: "Order ID" },
      { key: "customerName", label: "Customer Name" },
      { key: "orderDate", label: "Order Date" },
      { key: "orderAmount", label: "Order Amount", isCurrency: true },
      { key: "currentStatus", label: "Current Status", isBadge: true },
    ],
  },
  cancelledOrders: {
    title: "Cancelled Orders Today",
    columns: [
      { key: "orderId", label: "Order ID" },
      { key: "customerName", label: "Customer Name" },
      { key: "cancellationDate", label: "Cancellation Date" },
      { key: "cancellationReason", label: "Cancellation Reason" },
      { key: "orderAmount", label: "Order Amount", isCurrency: true },
      { key: "cancellationStatus", label: "Cancellation Status", isBadge: true },
    ],
  },
  revenue: {
    title: "Confirmed Revenue Today",
    columns: [
      { key: "orderId", label: "Order ID" },
      { key: "customerName", label: "Customer Name" },
      { key: "paymentDate", label: "Payment Date" },
      { key: "confirmedAmount", label: "Confirmed Amount", isCurrency: true },
      { key: "paymentStatus", label: "Payment Status", isBadge: true },
    ],
  },
  wishlistActivity: {
    title: "Wishlist Activity Today",
    columns: [
      { key: "customer", label: "Customer Name / Email" },
      { key: "productName", label: "Product Name" },
      { key: "activityType", label: "Activity Type", isBadge: true },
      { key: "activityDate", label: "Activity Date" },
    ],
  },
  cartActivity: {
    title: "Cart Activity Today",
    columns: [
      { key: "customer", label: "Customer Name / Email" },
      { key: "productName", label: "Product Name" },
      { key: "quantity", label: "Quantity" },
      { key: "activityType", label: "Activity Type", isBadge: true },
      { key: "activityDate", label: "Activity Date" },
    ],
  },
}

function getBadgeStyle(val: string): { bg: string; color: string; border: string } {
  const lower = val.toLowerCase()
  if (lower === "paid" || lower === "captured" || lower === "success" || lower === "added" || lower === "accepted" || lower === "delivered") {
    return { bg: "#ECFDF5", color: "#047857", border: "#A7F3D0" }
  }
  if (lower === "cancelled" || lower === "rejected" || lower === "removed") {
    return { bg: "#FEF2F2", color: "#B91C1C", border: "#FECACA" }
  }
  return { bg: "#FFF7ED", color: "#C2410C", border: "#FED7AA" }
}

function renderCellValue(col: ColumnDef, raw: string | number | undefined) {
  if (raw === undefined || raw === null || raw === "") return "—"
  if (col.isCurrency) return formatPrice(Number(raw) || 0)
  if (col.isBadge) {
    const str = String(raw)
    const st = getBadgeStyle(str)
    return (
      <span
        style={{
          display: "inline-block",
          padding: "2px 8px",
          borderRadius: 999,
          fontSize: 11.5,
          fontWeight: 700,
          background: st.bg,
          color: st.color,
          border: `1px solid ${st.border}`,
          whiteSpace: "nowrap",
        }}
      >
        {str}
      </span>
    )
  }
  return String(raw)
}

export default function AnalyticsDashboardClient({
  initialAnalytics,
}: AnalyticsDashboardClientProps) {
  const [analytics, setAnalytics] = useState<TodayBusinessAnalytics>(initialAnalytics)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const [selectedMetric, setSelectedMetric] = useState<AnalyticsMetricKey | null>(null)
  const [detailData, setDetailData] = useState<TodayAnalyticsDetailsResponse | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState("")
  const [detailPage, setDetailPage] = useState(1)

  const fetchMetricDetails = useCallback(
    async (metric: AnalyticsMetricKey, page = 1, forceRefresh = false) => {
      setDetailLoading(true)
      setDetailError("")
      try {
        const params = new URLSearchParams({
          metric,
          page: String(page),
          limit: "10",
        })
        if (forceRefresh) params.set("refresh", "1")
        const res = await fetch(`/api/product-manager/analytics/today/details?${params.toString()}`, {
          cache: "no-store",
        })
        if (res.status === 401) {
          window.location.href = "/secure-product-login?error=unauthorized"
          return
        }
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data?.details) {
          throw new Error(data?.error || "Failed to load widget records")
        }
        setDetailData(data.details)
        setDetailPage(data.details.pagination.page)
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : "Unable to load records")
      } finally {
        setDetailLoading(false)
      }
    },
    []
  )

  const fetchTodayAnalytics = useCallback(
    async (forceRefresh = true) => {
      setLoading(true)
      setError("")
      try {
        const res = await fetch(
          `/api/product-manager/analytics/today${forceRefresh ? "?refresh=1" : ""}`,
          { cache: "no-store" }
        )
        if (res.status === 401) {
          window.location.href = "/secure-product-login?error=unauthorized"
          return
        }
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data?.analytics) {
          throw new Error(data?.error || "Failed to refresh today's analytics")
        }
        setAnalytics(data.analytics)

        if (selectedMetric) {
          await fetchMetricDetails(selectedMetric, detailPage, forceRefresh)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load analytics")
      } finally {
        setLoading(false)
      }
    },
    [selectedMetric, detailPage, fetchMetricDetails]
  )

  // Refresh on initial mount to ensure fresh IST data when opening the dashboard
  useEffect(() => {
    void fetchTodayAnalytics(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Automatically refresh at IST midnight when the reporting date rolls over
  useEffect(() => {
    const interval = setInterval(() => {
      const currentISTDate = getISTDateKey()
      if (currentISTDate !== analytics.dateIST) {
        void fetchTodayAnalytics(true)
      }
    }, 30_000)

    return () => clearInterval(interval)
  }, [analytics.dateIST, fetchTodayAnalytics])

  const handleWidgetClick = (metric: AnalyticsMetricKey) => {
    if (selectedMetric === metric) {
      setSelectedMetric(null)
      setDetailData(null)
      setDetailError("")
      return
    }
    setSelectedMetric(metric)
    setDetailPage(1)
    void fetchMetricDetails(metric, 1, false)
  }

  const { cards } = analytics

  const statCards: StatCardConfig[] = [
    {
      key: "totalOrders",
      label: "Total Orders Today",
      sublabel: "Orders placed today",
      value: cards.totalOrders.toLocaleString("en-IN"),
      accent: "#17191C",
      bg: "#F3F4F6",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
          <line x1="3" y1="6" x2="21" y2="6" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      ),
    },
    {
      key: "successfulPayments",
      label: "Successful Payments Today",
      sublabel: "Confirmed paid orders",
      value: cards.successfulPayments.toLocaleString("en-IN"),
      accent: "#059669",
      bg: "#ECFDF5",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      ),
    },
    {
      key: "pendingOrders",
      label: "Pending Orders",
      sublabel: "Awaiting payment / confirmation",
      value: cards.pendingOrders.toLocaleString("en-IN"),
      accent: "#D97706",
      bg: "#FEF3C7",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      ),
    },
    {
      key: "cancelledOrders",
      label: "Cancelled Orders",
      sublabel: "Cancelled / rejected today",
      value: cards.cancelledOrders.toLocaleString("en-IN"),
      accent: "#DC2626",
      bg: "#FEF2F2",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="10" />
          <line x1="15" y1="9" x2="9" y2="15" />
          <line x1="9" y1="9" x2="15" y2="15" />
        </svg>
      ),
    },
    {
      key: "revenue",
      label: "Confirmed Revenue Today",
      sublabel: "Paid order total today",
      value: formatPrice(cards.revenue),
      accent: "#047857",
      bg: "#D1FAE5",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      ),
    },
    {
      key: "wishlistActivity",
      label: "Wishlist Activity",
      sublabel: `+${cards.wishlistAdditions} added / -${cards.wishlistRemovals} removed`,
      value: cards.wishlistActivity.toLocaleString("en-IN"),
      accent: "#7C3AED",
      bg: "#F5F3FF",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      ),
    },
    {
      key: "cartActivity",
      label: "Cart Activity",
      sublabel: `+${cards.cartAdditions} added / -${cards.cartRemovals} removed`,
      value: cards.cartActivity.toLocaleString("en-IN"),
      accent: "#F36B12",
      bg: "#FFF4ED",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        </svg>
      ),
    },
  ]

  const activeConfig = selectedMetric ? TABLE_COLUMNS[selectedMetric] : null

  return (
    <div>
      {/* ── Page Header ── */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 16,
          marginBottom: 24,
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
            <h1 style={{ fontSize: 24, fontWeight: 800, color: "#17191C", margin: 0 }}>
              Today&apos;s Overview
            </h1>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: "#F36B12",
                background: "#FFF4ED",
                border: "1px solid #FFE4D1",
                padding: "3px 10px",
                borderRadius: 999,
              }}
            >
              IST (00:00:00 – 23:59:59)
            </span>
          </div>
          <p style={{ fontSize: 14, color: "#4B5563", margin: "0 0 4px", fontWeight: 600 }}>
            {analytics.displayDate}
          </p>
          <p style={{ fontSize: 12.5, color: "#6B7280", margin: 0 }}>
            Last updated: {analytics.lastUpdatedIST} • Click any card to inspect live records
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchTodayAnalytics(true)}
          disabled={loading}
          className="pm-btn pm-btn-primary"
          style={{ opacity: loading ? 0.75 : 1, cursor: loading ? "wait" : "pointer" }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            style={{
              transform: loading ? "rotate(180deg)" : "none",
              transition: "transform 0.3s ease",
            }}
          >
            <polyline points="23 4 23 10 17 10" />
            <polyline points="1 20 1 14 7 14" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
          <span>{loading ? "Refreshing…" : "Refresh Data"}</span>
        </button>
      </div>

      {/* ── Error State ── */}
      {error && (
        <div
          style={{
            padding: "12px 16px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: 10,
            color: "#B91C1C",
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 20,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchTodayAnalytics(true)}
            style={{
              background: "#DC2626",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 6,
              padding: "6px 12px",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Clickable Statistic Cards Grid ── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 16,
          marginBottom: 26,
          opacity: loading ? 0.72 : 1,
          transition: "opacity 0.2s ease",
        }}
      >
        {statCards.map((card) => {
          const isActive = selectedMetric === card.key
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => handleWidgetClick(card.key)}
              aria-pressed={isActive}
              style={{
                textAlign: "left",
                background: isActive ? "#FFFBF7" : "#FFFFFF",
                border: isActive ? "2px solid #F36B12" : "1px solid #E5E7EB",
                borderRadius: 12,
                padding: "18px 18px 14px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 12,
                boxShadow: isActive
                  ? "0 6px 18px rgba(243, 107, 18, 0.14)"
                  : "0 1px 2px rgba(0, 0, 0, 0.03)",
                cursor: "pointer",
                transition: "border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease",
              }}
              onMouseEnter={(e) => {
                if (!isActive) {
                  e.currentTarget.style.borderColor = "#FDBA74"
                  e.currentTarget.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.06)"
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive) {
                  e.currentTarget.style.borderColor = "#E5E7EB"
                  e.currentTarget.style.boxShadow = "0 1px 2px rgba(0, 0, 0, 0.03)"
                }
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, width: "100%" }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#4B5563" }}>{card.label}</span>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 9,
                    background: card.bg,
                    color: card.accent,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {card.icon}
                </div>
              </div>
              <div style={{ width: "100%" }}>
                <div
                  style={{
                    fontSize: 26,
                    fontWeight: 800,
                    color: "#17191C",
                    letterSpacing: "-0.02em",
                    lineHeight: 1.15,
                  }}
                >
                  {card.value}
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 6,
                  }}
                >
                  <span style={{ fontSize: 12, color: "#6B7280" }}>{card.sublabel}</span>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: isActive ? "#F36B12" : "#9CA3AF",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {isActive ? "Active ▲" : "Details →"}
                  </span>
                </div>
              </div>
            </button>
          )
        })}
      </div>

      {/* ── Selected Widget Detail Table ── */}
      {selectedMetric && activeConfig && (
        <div
          className="pm-card"
          style={{
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: 12,
            padding: 20,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
              marginBottom: 16,
              paddingBottom: 14,
              borderBottom: "1px solid #F3F4F6",
            }}
          >
            <div>
              <h2 style={{ fontSize: 17, fontWeight: 800, color: "#17191C", margin: "0 0 4px" }}>
                {activeConfig.title}
              </h2>
              <p style={{ fontSize: 12.5, color: "#6B7280", margin: 0 }}>
                Showing today&apos;s records ({analytics.dateIST} IST) • Sorted newest first
                {detailData ? ` • ${detailData.pagination.total} total` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedMetric(null)
                setDetailData(null)
                setDetailError("")
              }}
              style={{
                background: "#F3F4F6",
                color: "#374151",
                border: "1px solid #E5E7EB",
                borderRadius: 8,
                padding: "8px 14px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              ← Back to Overview
            </button>
          </div>

          {detailLoading ? (
            <div style={{ padding: "36px 16px", textAlign: "center", color: "#6B7280", fontSize: 14 }}>
              Loading {activeConfig.title.toLowerCase()}…
            </div>
          ) : detailError ? (
            <div
              style={{
                padding: "16px",
                background: "#FEF2F2",
                border: "1px solid #FCA5A5",
                borderRadius: 8,
                color: "#B91C1C",
                fontSize: 13.5,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
              }}
            >
              <span>{detailError}</span>
              <button
                type="button"
                onClick={() => void fetchMetricDetails(selectedMetric, detailPage, true)}
                style={{
                  background: "#DC2626",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: 6,
                  padding: "6px 12px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Retry
              </button>
            </div>
          ) : !detailData || detailData.rows.length === 0 ? (
            <div
              style={{
                padding: "36px 16px",
                textAlign: "center",
                background: "#F9FAFB",
                borderRadius: 8,
                border: "1px dashed #E5E7EB",
                color: "#6B7280",
                fontSize: 13.5,
              }}
            >
              No records found for {activeConfig.title.toLowerCase()} today.
            </div>
          ) : (
            <>
              {/* Responsive Table */}
              <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: "2px solid #F3F4F6", textAlign: "left" }}>
                      {activeConfig.columns.map((col) => (
                        <th
                          key={col.key}
                          style={{
                            padding: "10px 12px",
                            fontSize: 11.5,
                            fontWeight: 700,
                            textTransform: "uppercase",
                            letterSpacing: "0.04em",
                            color: "#6B7280",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {detailData.rows.map((row, idx) => (
                      <tr
                        key={String(row.orderId || row.activityId || idx)}
                        style={{ borderBottom: "1px solid #F3F4F6" }}
                      >
                        {activeConfig.columns.map((col) => (
                          <td
                            key={col.key}
                            style={{
                              padding: "11px 12px",
                              color: "#17191C",
                              fontWeight: col.key === "orderId" || col.isCurrency ? 600 : 400,
                              whiteSpace: col.key === "cancellationReason" ? "normal" : "nowrap",
                            }}
                          >
                            {renderCellValue(col, row[col.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination (10 per page) */}
              {detailData.pagination.totalPages > 1 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                    marginTop: 16,
                    paddingTop: 14,
                    borderTop: "1px solid #F3F4F6",
                    fontSize: 13,
                    color: "#4B5563",
                  }}
                >
                  <span>
                    Page <strong>{detailData.pagination.page}</strong> of{" "}
                    <strong>{detailData.pagination.totalPages}</strong> (
                    {detailData.pagination.total} records)
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      disabled={detailData.pagination.page <= 1 || detailLoading}
                      onClick={() =>
                        void fetchMetricDetails(selectedMetric, detailData.pagination.page - 1, false)
                      }
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #E5E7EB",
                        background: "#FFFFFF",
                        fontWeight: 600,
                        cursor: detailData.pagination.page <= 1 ? "not-allowed" : "pointer",
                        opacity: detailData.pagination.page <= 1 ? 0.5 : 1,
                      }}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={
                        detailData.pagination.page >= detailData.pagination.totalPages ||
                        detailLoading
                      }
                      onClick={() =>
                        void fetchMetricDetails(selectedMetric, detailData.pagination.page + 1, false)
                      }
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #E5E7EB",
                        background: "#FFFFFF",
                        fontWeight: 600,
                        cursor:
                          detailData.pagination.page >= detailData.pagination.totalPages
                            ? "not-allowed"
                            : "pointer",
                        opacity:
                          detailData.pagination.page >= detailData.pagination.totalPages ? 0.5 : 1,
                      }}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

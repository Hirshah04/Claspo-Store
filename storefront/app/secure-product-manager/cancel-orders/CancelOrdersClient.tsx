"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { formatPrice } from "@/lib/format"
import { buildPaginationMeta, type PaginationMeta } from "@/lib/pagination"
import PaginationControls from "@/components/PaginationControls"
import { hasPMRole, type PMRole } from "@/lib/pm-roles"
import type { AdminRefundStatus, EnrichedAdminCancelledOrder } from "@/lib/admin-cancel-orders"

const REFUND_STATUS_BADGE: Record<
  AdminRefundStatus,
  { bg: string; color: string; border: string }
> = {
  "Refund Pending": { bg: "#FFF7ED", color: "#C2410C", border: "#FED7AA" },
  "UPI Transfer Initiated": { bg: "#EFF6FF", color: "#1D4ED8", border: "#BFDBFE" },
  "Refund Initiated": { bg: "#EFF6FF", color: "#1D4ED8", border: "#BFDBFE" },
  "Refund Processing": { bg: "#F5F3FF", color: "#6D28D9", border: "#DDD6FE" },
  "Refunded to Wallet": { bg: "#ECFDF5", color: "#047857", border: "#A7F3D0" },
  "Refund Completed": { bg: "#ECFDF5", color: "#059669", border: "#A7F3D0" },
  "Refund Failed": { bg: "#FEF2F2", color: "#DC2626", border: "#FECACA" },
  "No Refund Required": { bg: "#F3F4F6", color: "#4B5563", border: "#D1D5DB" },
}

function formatDateTime(iso: string): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
}

export default function CancelOrdersClient({
  userRoles = ["super_admin"],
}: {
  userRoles?: PMRole[]
}) {
  const canManageRefund = hasPMRole(userRoles, ["refund_manager"])
  const [orders, setOrders] = useState<EnrichedAdminCancelledOrder[]>([])
  const [pagination, setPagination] = useState<PaginationMeta>(() =>
    buildPaginationMeta(0, 1, 10)
  )
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({})
  const [statusFilter, setStatusFilter] = useState<string>("All")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(
    null
  )

  // Manual UPI Refund Modal state
  const [upiModalOrder, setUpiModalOrder] = useState<EnrichedAdminCancelledOrder | null>(null)
  const [upiIdInput, setUpiIdInput] = useState("")
  const [utrInput, setUtrInput] = useState("")
  const [transferDateInput, setTransferDateInput] = useState("")
  const [upiConfirmed, setUpiConfirmed] = useState(false)
  const [upiAppOpenedHint, setUpiAppOpenedHint] = useState("")
  const [upiModalError, setUpiModalError] = useState("")
  const [upiBusy, setUpiBusy] = useState(false)

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message })
    setTimeout(() => setToast(null), 6000)
  }

  const loadCancelOrders = useCallback(
    async (targetPage = 1, status = statusFilter, q = search) => {
      setLoading(true)
      setError("")
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: "10",
        })
        if (status && status !== "All") params.set("status", status)
        if (q.trim()) params.set("search", q.trim())

        const res = await fetch(`/api/product-manager/cancel-orders?${params.toString()}`, {
          cache: "no-store",
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || "Failed to load cancelled orders")
        setOrders(data.orders ?? [])
        if (data.pagination) setPagination(data.pagination)
        if (data.statusCounts) setStatusCounts(data.statusCounts)
      } catch (err: any) {
        setError(err?.message || "Unable to load admin-cancelled orders.")
      } finally {
        setLoading(false)
      }
    },
    [statusFilter, search]
  )

  useEffect(() => {
    void loadCancelOrders(1, statusFilter, search)
  }, [loadCancelOrders, statusFilter, search])

  const openUpiModal = (order: EnrichedAdminCancelledOrder) => {
    setUpiModalOrder(order)
    setUpiIdInput(order.refundUpiId || "")
    setUtrInput("")
    const localIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16)
    setTransferDateInput(localIso)
    setUpiConfirmed(false)
    setUpiAppOpenedHint(
      order.refundStatus === "UPI Transfer Initiated"
        ? "UPI transfer was initiated. Complete the payment in your UPI app and enter the UTR / Transaction ID below to confirm."
        : ""
    )
    setUpiModalError("")
  }

  const handleWalletRefund = async (order: EnrichedAdminCancelledOrder) => {
    if (busyKey) return
    if (
      !window.confirm(
        `Confirm refund for Order ${order.orderId} via CLASPO Wallet (${formatPrice(order.eligibleTotalRefund)})?`
      )
    ) {
      return
    }

    setBusyKey(`${order.orderId}:wallet`)
    try {
      const res = await fetch(
        `/api/product-manager/cancel-orders/${encodeURIComponent(order.orderId)}/refund`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ method: "wallet" }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        showToast("error", data.error || "Wallet refund failed.")
        await loadCancelOrders(pagination.page, statusFilter, search)
        return
      }

      showToast(
        "success",
        `Order ${order.orderId}: ${formatPrice(data.refundAmount)} refunded to CLASPO Wallet (Tx: ${data.refundTransactionId}).`
      )
      await loadCancelOrders(pagination.page, statusFilter, search)
    } catch {
      showToast("error", "Network error while processing wallet refund.")
    } finally {
      setBusyKey(null)
    }
  }

  const handleTransferViaUpi = async () => {
    if (!upiModalOrder || upiBusy) return
    setUpiModalError("")
    setUpiBusy(true)
    try {
      const res = await fetch(
        `/api/product-manager/cancel-orders/${encodeURIComponent(upiModalOrder.orderId)}/refund`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            method: "upi_initiate",
            upiId: upiIdInput.trim(),
          }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        setUpiModalError(data.error || "Failed to initiate UPI transfer.")
        return
      }

      setUpiModalOrder((prev) =>
        prev
          ? {
              ...prev,
              refundStatus: "UPI Transfer Initiated",
              refundUpiId: data.upiId,
              refundId: data.refundId,
            }
          : null
      )
      setUpiAppOpenedHint(
        "Attempting to open your UPI payment app. If no compatible UPI app opens on this device, complete the transfer manually to the UPI ID above and enter the UTR / Transaction ID below."
      )

      if (data.upiLink) {
        try {
          window.location.href = data.upiLink
        } catch {
          // fallback hint is already displayed
        }
      }

      await loadCancelOrders(pagination.page, statusFilter, search)
    } catch {
      setUpiModalError("Network error while initiating UPI transfer.")
    } finally {
      setUpiBusy(false)
    }
  }

  const handleConfirmUpiTransfer = async () => {
    if (!upiModalOrder || upiBusy) return
    setUpiModalError("")
    if (!upiConfirmed) {
      setUpiModalError("Please check the confirmation box before completing the refund.")
      return
    }
    setUpiBusy(true)
    try {
      const res = await fetch(
        `/api/product-manager/cancel-orders/${encodeURIComponent(upiModalOrder.orderId)}/refund`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            method: "upi_confirm",
            upiId: upiIdInput.trim(),
            utrNumber: utrInput.trim(),
            transferDate: transferDateInput || undefined,
            confirmed: true,
          }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        setUpiModalError(data.error || "Failed to confirm UPI transfer.")
        return
      }

      const emailNote = data.emailSent
        ? " Customer confirmation email sent."
        : data.emailError
        ? ` (Email warning: ${data.emailError})`
        : ""
      showToast(
        "success",
        `Order ${upiModalOrder.orderId}: UPI refund ${formatPrice(data.refundAmount)} completed (UTR: ${data.refundTransactionId}).${emailNote}`
      )
      setUpiModalOrder(null)
      await loadCancelOrders(pagination.page, statusFilter, search)
    } catch {
      setUpiModalError("Network error while confirming UPI transfer.")
    } finally {
      setUpiBusy(false)
    }
  }

  const handleMarkUpiFailed = async () => {
    if (!upiModalOrder || upiBusy) return
    setUpiModalError("")
    setUpiBusy(true)
    try {
      const res = await fetch(
        `/api/product-manager/cancel-orders/${encodeURIComponent(upiModalOrder.orderId)}/refund`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            method: "upi_fail",
            reason: "UPI transfer marked as failed by admin.",
          }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        setUpiModalError(data.error || "Failed to update refund status.")
        return
      }
      showToast("error", `Order ${upiModalOrder.orderId}: Marked as Refund Failed.`)
      setUpiModalOrder(null)
      await loadCancelOrders(pagination.page, statusFilter, search)
    } catch {
      setUpiModalError("Network error while updating refund status.")
    } finally {
      setUpiBusy(false)
    }
  }

  return (
    <div style={{ padding: "24px 28px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 22,
        }}
      >
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: "#111827", margin: 0 }}>
            Cancel Orders &amp; Refunds
          </h1>
          <p style={{ fontSize: 13.5, color: "#6B7280", margin: "4px 0 0" }}>
            Orders cancelled or rejected by the PM team. Issue refunds to CLASPO Wallet or the original payment gateway.
          </p>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order ID, customer, reason..."
            style={{
              padding: "8px 12px",
              borderRadius: 8,
              border: "1px solid #D1D5DB",
              fontSize: 13.5,
              minWidth: 220,
              background: "#FFFFFF",
            }}
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{
              padding: "8px 12px",
              borderRadius: 8,
              border: "1px solid #D1D5DB",
              fontSize: 13.5,
              background: "#FFFFFF",
            }}
          >
            <option value="All">All Refund Statuses ({statusCounts.All ?? pagination.total})</option>
            <option value="Refund Pending">
              Refund Pending ({statusCounts["Refund Pending"] ?? 0})
            </option>
            <option value="UPI Transfer Initiated">
              UPI Transfer Initiated ({statusCounts["UPI Transfer Initiated"] ?? 0})
            </option>
            <option value="Refund Initiated">
              Refund Initiated ({statusCounts["Refund Initiated"] ?? 0})
            </option>
            <option value="Refunded to Wallet">
              Refunded to Wallet ({statusCounts["Refunded to Wallet"] ?? 0})
            </option>
            <option value="Refund Completed">
              Refund Completed ({statusCounts["Refund Completed"] ?? 0})
            </option>
            <option value="Refund Failed">
              Refund Failed ({statusCounts["Refund Failed"] ?? 0})
            </option>
            <option value="No Refund Required">
              No Refund Required ({statusCounts["No Refund Required"] ?? 0})
            </option>
          </select>
        </div>
      </div>

      {toast && (
        <div
          style={{
            padding: "12px 16px",
            background: toast.type === "success" ? "#ECFDF5" : "#FEF2F2",
            border: `1px solid ${toast.type === "success" ? "#A7F3D0" : "#FECACA"}`,
            borderRadius: 10,
            color: toast.type === "success" ? "#065F46" : "#991B1B",
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 18,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "inherit",
              fontWeight: 800,
            }}
          >
            ×
          </button>
        </div>
      )}

      {error && (
        <div
          style={{
            padding: "12px 16px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: 10,
            color: "#DC2626",
            marginBottom: 18,
          }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: 40, textAlign: "center", color: "#6B7280" }}>
          Loading cancelled orders…
        </div>
      ) : orders.length === 0 ? (
        <div
          style={{
            padding: 48,
            textAlign: "center",
            background: "#FFFFFF",
            border: "1px solid #E5E7EB",
            borderRadius: 12,
            color: "#6B7280",
          }}
        >
          No admin-cancelled orders found.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          {orders.map((o) => {
            const badge =
              REFUND_STATUS_BADGE[o.refundStatus] || REFUND_STATUS_BADGE["Refund Pending"]
            const isWalletBusy = busyKey === `${o.orderId}:wallet`
            const isGatewayBusy = busyKey === `${o.orderId}:gateway`

            return (
              <div
                key={o.orderId}
                style={{
                  background: "#FFFFFF",
                  border: "1px solid #E5E7EB",
                  borderRadius: 12,
                  padding: "18px 20px",
                  display: "grid",
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 14,
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <Link
                        href={`/secure-product-manager/orders/${encodeURIComponent(o.orderId)}`}
                        style={{
                          fontFamily: "monospace",
                          fontWeight: 800,
                          fontSize: 15,
                          color: "#F36B12",
                          textDecoration: "none",
                        }}
                      >
                        {o.orderId}
                      </Link>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "#FEF2F2",
                          color: "#991B1B",
                          border: "1px solid #FECACA",
                        }}
                      >
                        {o.orderStatus}
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 800,
                          padding: "2px 10px",
                          borderRadius: 999,
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                        }}
                      >
                        {o.refundStatus}
                      </span>
                    </div>

                    <div style={{ fontSize: 14, fontWeight: 700, color: "#111827", marginTop: 6 }}>
                      {o.customerName}{" "}
                      <span style={{ fontWeight: 500, color: "#6B7280" }}>
                        ({o.customerEmail || "No email"})
                      </span>
                    </div>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 12, color: "#6B7280" }}>Original Order Amount</div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: "#111827" }}>
                      {formatPrice(o.originalOrderAmount)}
                    </div>
                    <div style={{ fontSize: 12, color: "#4B5563" }}>
                      Payment: <strong>{o.paymentMethod}</strong> ({o.paymentStatus})
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    gap: 10,
                    padding: "12px 14px",
                    background: "#F9FAFB",
                    borderRadius: 10,
                    border: "1px solid #E5E7EB",
                    fontSize: 12.5,
                    color: "#374151",
                  }}
                >
                  <div>
                    <div style={{ color: "#6B7280", fontWeight: 600 }}>Order Date</div>
                    <div style={{ fontWeight: 700 }}>{formatDateTime(o.orderDate)}</div>
                  </div>
                  <div>
                    <div style={{ color: "#6B7280", fontWeight: 600 }}>Cancellation Date</div>
                    <div style={{ fontWeight: 700 }}>{formatDateTime(o.cancellationDate)}</div>
                  </div>
                  <div>
                    <div style={{ color: "#6B7280", fontWeight: 600 }}>Payment Allocation</div>
                    <div style={{ fontWeight: 700 }}>
                      Wallet: {formatPrice(o.walletPaid)} • Gateway: {formatPrice(o.externalPaid)}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: "#6B7280", fontWeight: 600 }}>Cancellation Reason</div>
                    <div style={{ fontWeight: 600 }}>{o.cancellationReason}</div>
                  </div>
                </div>

                {(o.refundMethod || o.refundTransactionId || o.refundDate || o.refundError) && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 16,
                      padding: "10px 14px",
                      background: o.refundStatus === "Refund Failed" ? "#FEF2F2" : "#ECFDF5",
                      border: `1px solid ${
                        o.refundStatus === "Refund Failed" ? "#FECACA" : "#A7F3D0"
                      }`,
                      borderRadius: 8,
                      fontSize: 12.5,
                      color: o.refundStatus === "Refund Failed" ? "#991B1B" : "#065F46",
                    }}
                  >
                    {o.refundMethod && (
                      <span>
                        <strong>Method:</strong> {o.refundMethod}
                      </span>
                    )}
                    {o.refundAmount > 0 && (
                      <span>
                        <strong>Refunded:</strong> {formatPrice(o.refundAmount)}
                      </span>
                    )}
                    {o.refundTransactionId && (
                      <span>
                        <strong>Ref / Tx ID:</strong>{" "}
                        <span style={{ fontFamily: "monospace" }}>{o.refundTransactionId}</span>
                      </span>
                    )}
                    {o.refundDate && (
                      <span>
                        <strong>Refund Date:</strong> {formatDateTime(o.refundDate)}
                      </span>
                    )}
                    {o.refundError && (
                      <span>
                        <strong>Error:</strong> {o.refundError}
                      </span>
                    )}
                  </div>
                )}

                {canManageRefund &&
                  (o.refundStatus === "Refund Pending" ||
                    o.refundStatus === "UPI Transfer Initiated" ||
                    o.refundStatus === "Refund Failed") && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        flexWrap: "wrap",
                        paddingTop: 4,
                      }}
                    >
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={!o.canRefundToWallet || Boolean(busyKey)}
                          onClick={() => handleWalletRefund(o)}
                          style={{
                            padding: "9px 16px",
                            borderRadius: 8,
                            border: "none",
                            background: o.canRefundToWallet ? "#059669" : "#D1D5DB",
                            color: "#FFFFFF",
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: o.canRefundToWallet && !busyKey ? "pointer" : "not-allowed",
                          }}
                        >
                          {isWalletBusy
                            ? "Crediting Wallet…"
                            : `Refund to CLASPO Wallet (${formatPrice(o.eligibleTotalRefund)})`}
                        </button>

                        <button
                          type="button"
                          disabled={!o.canRefundToGateway || Boolean(busyKey)}
                          onClick={() => openUpiModal(o)}
                          title={o.gatewayDisabledReason || undefined}
                          style={{
                            padding: "9px 16px",
                            borderRadius: 8,
                            border: "1px solid #D1D5DB",
                            background: o.canRefundToGateway ? "#17191C" : "#F3F4F6",
                            color: o.canRefundToGateway ? "#FFFFFF" : "#9CA3AF",
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: o.canRefundToGateway && !busyKey ? "pointer" : "not-allowed",
                          }}
                        >
                          {o.refundStatus === "UPI Transfer Initiated"
                            ? `Confirm UPI Refund (${formatPrice(o.eligibleGatewayRefund)})`
                            : `Refund to Payment Method (${formatPrice(o.eligibleGatewayRefund)})`}
                        </button>
                      </div>

                      {!o.canRefundToGateway && o.gatewayDisabledReason && (
                        <span style={{ fontSize: 12, color: "#6B7280" }}>
                          {o.gatewayDisabledReason}
                        </span>
                      )}
                    </div>
                  )}
              </div>
            )
          })}
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div style={{ marginTop: 20 }}>
          <PaginationControls
            pagination={pagination}
            onPageChange={(p) => loadCancelOrders(p, statusFilter, search)}
          />
        </div>
      )}

      {/* Manual UPI Refund Confirmation Modal */}
      {upiModalOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="UPI Refund Transfer"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(17, 24, 39, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 1000,
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: 14,
              maxWidth: 540,
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: "22px 24px",
              boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
              display: "grid",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#111827" }}>
                Refund via UPI Transfer
              </h2>
              <button
                type="button"
                onClick={() => setUpiModalOrder(null)}
                style={{
                  background: "none",
                  border: "none",
                  fontSize: 20,
                  cursor: "pointer",
                  color: "#6B7280",
                }}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
                padding: 12,
                background: "#F9FAFB",
                border: "1px solid #E5E7EB",
                borderRadius: 10,
                fontSize: 13,
              }}
            >
              <div>
                <div style={{ color: "#6B7280", fontSize: 11.5 }}>Order ID</div>
                <div style={{ fontWeight: 700, fontFamily: "monospace" }}>
                  {upiModalOrder.orderId}
                </div>
              </div>
              <div>
                <div style={{ color: "#6B7280", fontSize: 11.5 }}>Refund Amount</div>
                <div style={{ fontWeight: 800, color: "#059669", fontSize: 15 }}>
                  {formatPrice(upiModalOrder.eligibleGatewayRefund)}
                </div>
              </div>
              <div>
                <div style={{ color: "#6B7280", fontSize: 11.5 }}>Customer Name</div>
                <div style={{ fontWeight: 700 }}>{upiModalOrder.customerName}</div>
              </div>
              <div>
                <div style={{ color: "#6B7280", fontSize: 11.5 }}>Customer Email</div>
                <div style={{ fontWeight: 600, wordBreak: "break-all" }}>
                  {upiModalOrder.customerEmail || "—"}
                </div>
              </div>
              <div>
                <div style={{ color: "#6B7280", fontSize: 11.5 }}>Original Payment Method</div>
                <div style={{ fontWeight: 700 }}>{upiModalOrder.paymentMethod}</div>
              </div>
              <div>
                <div style={{ color: "#6B7280", fontSize: 11.5 }}>Refund Status</div>
                <div style={{ fontWeight: 700 }}>{upiModalOrder.refundStatus}</div>
              </div>
            </div>

            <div>
              <label
                htmlFor="upi-id-input"
                style={{ display: "block", fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}
              >
                Customer UPI ID
              </label>
              <input
                id="upi-id-input"
                type="text"
                value={upiIdInput}
                onChange={(e) => setUpiIdInput(e.target.value)}
                placeholder="e.g. customer@okicici"
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  fontSize: 13.5,
                }}
              />
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={upiBusy || !upiIdInput.trim()}
                onClick={handleTransferViaUpi}
                style={{
                  padding: "10px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: upiIdInput.trim() && !upiBusy ? "#F36B12" : "#D1D5DB",
                  color: "#FFFFFF",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: upiIdInput.trim() && !upiBusy ? "pointer" : "not-allowed",
                }}
              >
                {upiBusy ? "Processing…" : "Transfer via UPI"}
              </button>
            </div>

            {upiAppOpenedHint && (
              <div
                style={{
                  padding: "10px 12px",
                  background: "#EFF6FF",
                  border: "1px solid #BFDBFE",
                  borderRadius: 8,
                  color: "#1E40AF",
                  fontSize: 12.5,
                }}
              >
                {upiAppOpenedHint}
              </div>
            )}

            <div
              style={{
                borderTop: "1px solid #E5E7EB",
                paddingTop: 14,
                display: "grid",
                gap: 10,
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 800, color: "#111827" }}>
                Confirm UPI Transfer
              </div>

              <div>
                <label
                  htmlFor="utr-input"
                  style={{ display: "block", fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}
                >
                  UPI Transaction ID / UTR Number *
                </label>
                <input
                  id="utr-input"
                  type="text"
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  placeholder="Enter bank UTR / UPI reference number"
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 8,
                    border: "1px solid #D1D5DB",
                    fontSize: 13.5,
                    fontFamily: "monospace",
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="transfer-date-input"
                  style={{ display: "block", fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}
                >
                  Transfer Date
                </label>
                <input
                  id="transfer-date-input"
                  type="datetime-local"
                  value={transferDateInput}
                  onChange={(e) => setTransferDateInput(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 8,
                    border: "1px solid #D1D5DB",
                    fontSize: 13.5,
                  }}
                />
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  fontSize: 12.5,
                  color: "#374151",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={upiConfirmed}
                  onChange={(e) => setUpiConfirmed(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>
                  I confirm that I have manually transferred{" "}
                  <strong>{formatPrice(upiModalOrder.eligibleGatewayRefund)}</strong> to{" "}
                  <strong>{upiIdInput.trim() || "the customer UPI ID"}</strong> and verified the
                  UTR reference.
                </span>
              </label>

              {upiModalError && (
                <div
                  style={{
                    padding: "9px 12px",
                    background: "#FEF2F2",
                    border: "1px solid #FECACA",
                    borderRadius: 8,
                    color: "#991B1B",
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  {upiModalError}
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
                <button
                  type="button"
                  disabled={upiBusy}
                  onClick={handleMarkUpiFailed}
                  style={{
                    padding: "9px 14px",
                    borderRadius: 8,
                    border: "1px solid #FECACA",
                    background: "#FEF2F2",
                    color: "#DC2626",
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: upiBusy ? "not-allowed" : "pointer",
                  }}
                >
                  Mark Failed
                </button>

                <button
                  type="button"
                  disabled={upiBusy || !upiConfirmed || !utrInput.trim() || !upiIdInput.trim()}
                  onClick={handleConfirmUpiTransfer}
                  style={{
                    padding: "9px 16px",
                    borderRadius: 8,
                    border: "none",
                    background:
                      !upiBusy && upiConfirmed && utrInput.trim() && upiIdInput.trim()
                        ? "#059669"
                        : "#D1D5DB",
                    color: "#FFFFFF",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor:
                      !upiBusy && upiConfirmed && utrInput.trim() && upiIdInput.trim()
                        ? "pointer"
                        : "not-allowed",
                  }}
                >
                  {upiBusy ? "Saving…" : "Confirm UPI Transfer"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

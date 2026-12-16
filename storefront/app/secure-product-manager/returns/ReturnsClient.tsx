"use client"

import { useCallback, useEffect, useState } from "react"
import { formatPrice } from "@/lib/format"
import type { ReturnRequestRecord, ReturnStatus } from "@/lib/sheets"
import { buildPaginationMeta, type PaginationMeta } from "@/lib/pagination"
import PaginationControls from "@/components/PaginationControls"
import { hasPMRole, type PMRole } from "@/lib/pm-roles"

interface EnrichedManagerReturn extends ReturnRequestRecord {
  customerName: string
  customerEmail: string
  customerPhone: string
  productName: string
  productImage: string
  packLabel: string
  orderItems?: Array<{ name: string; packLabel?: string; quantity: number; imageUrl?: string }>
}

const STATUS_BADGE: Record<ReturnStatus, { bg: string; color: string; border: string }> = {
  Requested: { bg: "#FFF7ED", color: "#C2410C", border: "#FED7AA" },
  Approved: { bg: "#EFF6FF", color: "#1D4ED8", border: "#BFDBFE" },
  "Return Received": { bg: "#F5F3FF", color: "#6D28D9", border: "#DDD6FE" },
  "Wallet Credited": { bg: "#ECFDF5", color: "#059669", border: "#A7F3D0" },
  Rejected: { bg: "#FEF2F2", color: "#DC2626", border: "#FECACA" },
}

export default function ReturnsClient({ userRoles = ["super_admin"] }: { userRoles?: PMRole[] }) {
  const canManageReturnCancel = hasPMRole(userRoles, ["return_cancel_manager"])
  const canManageRefund = hasPMRole(userRoles, ["refund_manager"])
  const [returns, setReturns] = useState<EnrichedManagerReturn[]>([])
  const [pagination, setPagination] = useState<PaginationMeta>(() => buildPaginationMeta(0, 1, 10))
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("All")
  const [selected, setSelected] = useState<EnrichedManagerReturn | null>(null)
  const [remarks, setRemarks] = useState("")
  const [approvedAmt, setApprovedAmt] = useState("")
  const [updating, setUpdating] = useState(false)
  const [actionMessage, setActionMessage] = useState("")

  const loadReturns = useCallback(async (targetPage = 1, status = statusFilter) => {
    setLoading(true)
    setError("")
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: "10",
      })
      if (status && status !== "All") params.set("status", status)
      const res = await fetch(`/api/product-manager/returns?${params.toString()}`, { cache: "no-store" })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to load return requests")
      setReturns(data.returns ?? [])
      if (data.pagination) setPagination(data.pagination)
      if (data.statusCounts) setStatusCounts(data.statusCounts)
    } catch (err: any) {
      setError(err?.message || "Unable to load return requests.")
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    void loadReturns(1, statusFilter)
  }, [loadReturns, statusFilter])

  const openDetails = (r: EnrichedManagerReturn) => {
    setSelected(r)
    setRemarks(r.managerRemarks || "")
    setApprovedAmt(String(r.approvedAmount > 0 ? r.approvedAmount : r.requestedAmount))
    setActionMessage("")
  }

  const handleTransition = async (
    returnId: string,
    nextStatus: "Approved" | "Return Received" | "Wallet Credited" | "Rejected"
  ) => {
    if (nextStatus === "Rejected" && !remarks.trim()) {
      setActionMessage("Please enter a rejection reason in Manager Remarks.")
      return
    }
    setUpdating(true)
    setActionMessage("")
    try {
      const parsedAmt = Number(approvedAmt)
      const res = await fetch(`/api/product-manager/returns/${encodeURIComponent(returnId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nextStatus,
          managerRemarks: remarks.trim(),
          approvedAmount: Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update return status")
      }
      setActionMessage(
        nextStatus === "Wallet Credited" && data.walletCredited
          ? `Credited to CLASPO Wallet (Tx: ${data.walletCredited.transactionId}).`
          : `Status updated to ${nextStatus}.`
      )
      await loadReturns(pagination.page, statusFilter)
      setSelected((prev) => (prev ? { ...prev, ...data.returnRequest } : null))
    } catch (err: any) {
      setActionMessage(err?.message || "Update failed.")
    } finally {
      setUpdating(false)
    }
  }

  const filtered = returns

  return (
    <div style={{ padding: "24px 28px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: "#111827", margin: 0 }}>Return &amp; Cancellation Orders</h1>
          <p style={{ fontSize: 13.5, color: "#6B7280", margin: "4px 0 0" }}>
            Review customer return and cancellation requests, process Delhivery shipment cancellations, and issue CLASPO Wallet credits.
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 13.5, background: "#FFFFFF" }}
        >
          <option value="All">All Statuses ({statusCounts.All ?? pagination.total})</option>
          <option value="Requested">Requested</option>
          <option value="Approved">Approved</option>
          <option value="Return Received">Return Received</option>
          <option value="Wallet Credited">Wallet Credited</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      {error && (
        <div style={{ padding: "12px 16px", background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 10, color: "#DC2626", marginBottom: 18 }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: 40, textAlign: "center", color: "#6B7280" }}>Loading return requests…</div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: 48, textAlign: "center", background: "#FFFFFF", border: "1px solid #E5E7EB", borderRadius: 12, color: "#6B7280" }}>
          No return requests found.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {filtered.map((r) => {
            const badge = STATUS_BADGE[r.returnStatus] || STATUS_BADGE.Requested
            return (
              <div
                key={r.returnId}
                style={{
                  background: "#FFFFFF",
                  border: "1px solid #E5E7EB",
                  borderRadius: 12,
                  padding: "16px 20px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 16,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                  {r.productImage && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.productImage} alt="" style={{ width: 52, height: 52, objectFit: "cover", borderRadius: 8, border: "1px solid #E5E7EB" }} />
                  )}
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#F36B12" }}>{r.returnId}</span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 800,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: r.requestType === "Cancellation" ? "#FEF2F2" : "#FFF7ED",
                          color: r.requestType === "Cancellation" ? "#B91C1C" : "#C2410C",
                        }}
                      >
                        {r.requestType === "Cancellation" ? "Cancellation" : "Return"}
                      </span>
                      <span style={{ fontSize: 12, color: "#6B7280" }}>Order: {r.orderId}</span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 800,
                          padding: "2px 9px",
                          borderRadius: 999,
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                        }}
                      >
                        {r.returnStatus}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14.5, color: "#111827", marginTop: 4 }}>
                      {r.productName} ({r.packLabel}) × {r.returnQuantity}
                    </div>
                    <div style={{ fontSize: 12.5, color: "#6B7280", marginTop: 2 }}>
                      {r.customerName} ({r.customerEmail}) • Reason: {r.returnReason}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 800, fontSize: 16, color: "#111827" }}>
                      {formatPrice(r.approvedAmount > 0 ? r.approvedAmount : r.requestedAmount)}
                    </div>
                    <div style={{ fontSize: 11.5, color: "#6B7280" }}>
                      {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDetails(r)}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 8,
                      border: "1px solid #D1D5DB",
                      background: "#FFFFFF",
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Manage
                  </button>
                </div>
              </div>
            )
          })}

          <div className="pm-card" style={{ overflow: "hidden" }}>
            <PaginationControls
              pagination={pagination}
              loading={loading}
              itemLabel="return requests"
              onPageChange={(nextPage) => loadReturns(nextPage, statusFilter)}
            />
          </div>
        </div>
      )}

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(17, 24, 39, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div style={{ background: "#FFFFFF", borderRadius: 16, maxWidth: 620, width: "100%", maxHeight: "90vh", overflowY: "auto", padding: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>{selected.returnId}</h2>
              <button
                type="button"
                onClick={() => setSelected(null)}
                style={{ background: "none", border: "none", fontSize: 22, cursor: "pointer", color: "#6B7280" }}
              >
                ×
              </button>
            </div>

            <div style={{ display: "grid", gap: 10, fontSize: 13.5, color: "#374151", marginBottom: 16 }}>
              <div><strong>Order ID:</strong> {selected.orderId}</div>
              <div><strong>Customer:</strong> {selected.customerName} • {selected.customerEmail} • {selected.customerPhone}</div>
              <div><strong>Product:</strong> {selected.productName} ({selected.packLabel}) × {selected.returnQuantity}</div>
              {selected.orderItems && selected.orderItems.length > 0 && (
                <div style={{ background: "#F9FAFB", border: "1px solid #E5E7EB", borderRadius: 8, padding: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#6B7280", marginBottom: 6 }}>Ordered Items in Full Return:</div>
                  {selected.orderItems.map((it, idx) => (
                    <div key={idx} style={{ fontSize: 13, color: "#111827" }}>
                      • {it.name}{it.packLabel ? ` (${it.packLabel})` : ""} × {it.quantity}
                    </div>
                  ))}
                </div>
              )}
              <div><strong>Reason:</strong> {selected.returnReason}</div>
              <div><strong>Description:</strong> {selected.returnDescription}</div>
              <div><strong>Requested Amount:</strong> {formatPrice(selected.requestedAmount)}</div>
              <div><strong>Current Status:</strong> {selected.returnStatus}</div>
              {selected.supportingImages.length > 0 && (
                <div>
                  <strong>Supporting Images:</strong>
                  <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                    {selected.supportingImages.map((url, idx) => (
                      <a key={idx} href={url} target="_blank" rel="noopener noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt="" style={{ width: 68, height: 68, objectFit: "cover", borderRadius: 8, border: "1px solid #D1D5DB" }} />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {actionMessage && (
              <div style={{ padding: "10px 14px", borderRadius: 8, background: "#F0FDF4", border: "1px solid #86EFAC", color: "#166534", fontSize: 13, marginBottom: 14 }}>
                {actionMessage}
              </div>
            )}

            <div style={{ display: "grid", gap: 12, marginBottom: 16 }}>
              <div>
                <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>
                  Approved Credit Amount (₹, max {formatPrice(selected.requestedAmount)})
                </label>
                <input
                  type="number"
                  min={0}
                  max={selected.requestedAmount}
                  step="0.01"
                  disabled={selected.returnStatus === "Wallet Credited" || selected.returnStatus === "Rejected"}
                  value={approvedAmt}
                  onChange={(e) => setApprovedAmt(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #D1D5DB" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>
                  Manager Remarks (required if rejecting)
                </label>
                <textarea
                  rows={2}
                  disabled={selected.returnStatus === "Wallet Credited" || selected.returnStatus === "Rejected"}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #D1D5DB" }}
                />
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
              {(() => {
                const isCancel = selected.requestType === "Cancellation"
                return (
                  <>
                    {canManageReturnCancel && selected.returnStatus === "Requested" && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => handleTransition(selected.returnId, "Approved")}
                        style={{ padding: "9px 16px", borderRadius: 8, border: "none", background: "#2563EB", color: "#FFFFFF", fontWeight: 700, cursor: "pointer" }}
                      >
                        {isCancel ? "Approve Cancellation" : "Approve Return"}
                      </button>
                    )}
                    {canManageReturnCancel && selected.returnStatus === "Approved" && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => handleTransition(selected.returnId, "Return Received")}
                        style={{ padding: "9px 16px", borderRadius: 8, border: "none", background: "#7C3AED", color: "#FFFFFF", fontWeight: 700, cursor: "pointer" }}
                      >
                        {isCancel ? "Mark Cancellation Processing" : "Mark Return Received"}
                      </button>
                    )}
                    {canManageRefund &&
                      ((isCancel && selected.returnStatus === "Approved") ||
                        selected.returnStatus === "Return Received") && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => handleTransition(selected.returnId, "Wallet Credited")}
                        style={{ padding: "9px 16px", borderRadius: 8, border: "none", background: "#059669", color: "#FFFFFF", fontWeight: 700, cursor: "pointer" }}
                      >
                        {isCancel
                          ? "Complete Cancellation & Credit Wallet"
                          : "Complete & Credit Wallet"}
                      </button>
                    )}
                    {canManageReturnCancel &&
                      (selected.returnStatus === "Requested" ||
                        selected.returnStatus === "Approved" ||
                        selected.returnStatus === "Return Received") && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => handleTransition(selected.returnId, "Rejected")}
                        style={{ padding: "9px 16px", borderRadius: 8, border: "none", background: "#DC2626", color: "#FFFFFF", fontWeight: 700, cursor: "pointer" }}
                      >
                        {isCancel ? "Reject Cancellation" : "Reject Return"}
                      </button>
                    )}
                  </>
                )
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

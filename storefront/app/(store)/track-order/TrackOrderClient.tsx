"use client"

import { useSession, signIn } from "next-auth/react"
import { customerSignOut } from "@/lib/logout"
import { useEffect, useState, useCallback } from "react"
import Link from "next/link"
import type { Order, OrderStatusHistoryItem, ReturnRequestRecord } from "@/lib/sheets"
import { calculateEligibleRefundAmount } from "@/lib/return-refund"
import { formatPrice } from "@/lib/format"
import ClaspoLoader from "@/components/ClaspoLoader"
import PaginationControls from "@/components/PaginationControls"
import { buildPaginationMeta, type PaginationMeta } from "@/lib/pagination"
import GstInvoiceModal from "@/components/GstInvoiceModal"

// Types for Customer Order display
interface EnrichedCustomerOrder extends Order {
  history?: OrderStatusHistoryItem[]
}

const TRACKING_STEPS = [
  { key: "Accepted", label: "Order Accepted", field: "acceptedAt" as const },
  { key: "Packing", label: "Packing", field: "packingAt" as const },
  { key: "Ready to Ship", label: "Ready to Ship", field: "readyToShipAt" as const },
  { key: "Shipping", label: "Shipping", field: "shippingAt" as const },
  { key: "Collected by Customer", label: "Collected by Customer", field: "collectedAt" as const },
] as const

const LIFECYCLE_ORDER = [
  "Pending",
  "Accepted",
  "Packing",
  "Ready to Ship",
  "Shipping",
  "Collected by Customer",
]

function formatCustomerDateTime(iso?: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

interface ParsedOrderProduct {
  productId: string
  name: string
  imageUrl?: string
  packId?: string
  packLabel?: string
  quantity: number
  color?: string
  effectivePrice?: number
}

function parseCustomerOrderProducts(itemsField: string): ParsedOrderProduct[] {
  if (!itemsField) return []
  const trimmed = itemsField.trim()
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.map((x) => ({
          productId: String(x.productId || x.id || ""),
          name: String(x.name || "Product"),
          imageUrl: x.imageUrl ? String(x.imageUrl) : undefined,
          packId: x.packId ? String(x.packId) : "",
          packLabel: x.packLabel ? String(x.packLabel) : undefined,
          quantity: Math.max(1, Math.floor(Number(x.quantity ?? x.qty) || 1)),
          color: x.colorName || x.cname,
          effectivePrice: Number.isFinite(Number(x.effectivePrice)) ? Number(x.effectivePrice) : undefined,
        }))
      }
    } catch {
      // fallback to text parser
    }
  }

  return trimmed
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((part) => {
      const qtyMatch = part.match(/^(.*?)\s+x(\d+)$/i)
      const base = qtyMatch ? qtyMatch[1].trim() : part
      const quantity = qtyMatch ? Math.max(1, parseInt(qtyMatch[2], 10)) : 1
      const colorMatch = base.match(/^(.*?)\s*\(([^)]+)\)$/)
      return {
        productId: "",
        name: colorMatch ? colorMatch[1].trim() : base,
        color: colorMatch ? colorMatch[2].trim() : undefined,
        quantity,
      }
    })
}

const RETURN_WINDOW_DAYS = 7
const RETURN_REASONS = [
  "Damaged product",
  "Defective product",
  "Wrong product received",
  "Missing items",
  "Product not as described",
  "Other",
] as const

const CANCELLATION_REASONS = [
  "Ordered by mistake",
  "Found a better price",
  "Need to change address / phone",
  "Delivery taking too long",
  "Other",
] as const

function getRequestDisplayStatus(req: ReturnRequestRecord): string {
  if (req.requestType === "Cancellation") {
    switch (req.returnStatus) {
      case "Requested":
        return "Cancellation Requested"
      case "Approved":
        return "Cancellation Approved"
      case "Return Received":
        return "Cancellation Processing"
      case "Wallet Credited":
        return "Order Cancelled"
      case "Rejected":
        return "Cancellation Rejected"
      default:
        return req.returnStatus
    }
  }
  return req.returnStatus
}

function isOrderReturnWindowActive(order: Order): boolean {
  const status = (order.orderStatus || order.status || "").trim()
  if (status !== "Collected by Customer" && status !== "Delivered") return false
  const anchor = order.collectedAt || order.updatedAt || order.createdAt
  if (!anchor) return true
  const d = new Date(anchor)
  if (Number.isNaN(d.getTime())) return true
  const elapsedDays = (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)
  return elapsedDays <= RETURN_WINDOW_DAYS
}

function StatusBadge({ status }: { status: string }) {
  let color = "#4B5563"
  let bg = "#F3F4F6"
  let border = "#D1D5DB"

  switch (status) {
    case "Pending":
      color = "#C2410C"
      bg = "#FFF7ED"
      border = "#FED7AA"
      break
    case "Accepted":
      color = "#047857"
      bg = "#ECFDF5"
      border = "#A7F3D0"
      break
    case "Packing":
      color = "#6D28D9"
      bg = "#F5F3FF"
      border = "#DDD6FE"
      break
    case "Ready to Ship":
      color = "#1D4ED8"
      bg = "#EFF6FF"
      border = "#BFDBFE"
      break
    case "Shipping":
      color = "#059669"
      bg = "#F0FDF4"
      border = "#86EFAC"
      break
    case "Collected by Customer":
    case "Delivered":
      color = "#065F46"
      bg = "#ECFDF5"
      border = "#34D399"
      break
    case "Order Returned":
      color = "#0F766E"
      bg = "#F0FDFA"
      border = "#99F6E4"
      break
    case "Cancelled":
      color = "#DC2626"
      bg = "#FEF2F2"
      border = "#FECACA"
      break
      bg = "#F0FDFA"
      border = "#5EEAD4"
      break
    case "Cancelled":
    case "Rejected":
      color = "#B91C1C"
      bg = "#FEF2F2"
      border = "#FECACA"
      break
    case "Cancelled":
      color = "#4B5563"
      bg = "#F3F4F6"
      border = "#D1D5DB"
      break
  }

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 12px",
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 700,
        color,
        background: bg,
        border: `1px solid ${border}`,
      }}
    >
      {status}
    </span>
  )
}

function OrderTrackingTimeline({ order }: { order: EnrichedCustomerOrder }) {
  const currentStatus = order.orderStatus || order.status || "Pending"

  // 1. Rejected status display
  if (currentStatus === "Rejected") {
    return (
      <div
        style={{
          marginTop: 18,
          background: "#FEF2F2",
          border: "1px solid #FECACA",
          borderRadius: 12,
          padding: "16px 20px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              background: "#FEE2E2",
              color: "#DC2626",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
              fontSize: 14,
            }}
          >
            ✕
          </div>
          <span style={{ fontWeight: 800, color: "#991B1B", fontSize: 15 }}>
            Order Rejected
          </span>
          {order.rejectedAt && (
            <span style={{ fontSize: 12, color: "#7F1D1D" }}>
              • {formatCustomerDateTime(order.rejectedAt)}
            </span>
          )}
        </div>
        <p style={{ fontSize: 13.5, color: "#7F1D1D", margin: "0 0 10px", lineHeight: 1.5 }}>
          We regret to inform you that this order could not be fulfilled.
        </p>
        <div
          style={{
            background: "#FFFFFF",
            padding: "10px 14px",
            borderRadius: 8,
            border: "1px solid #FCA5A5",
            fontSize: 13,
            color: "#991B1B",
          }}
        >
          <strong>Reason: </strong>
          <span>{order.rejectionReason || "No specific reason provided."}</span>
        </div>
      </div>
    )
  }

  // 1b. Cancelled status display
  if (currentStatus === "Cancelled") {
    return (
      <div
        style={{
          marginTop: 18,
          background: "#FEF2F2",
          border: "1px solid #FECACA",
          borderRadius: 12,
          padding: "16px 20px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              background: "#FEE2E2",
              color: "#DC2626",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
              fontSize: 14,
            }}
          >
            ✕
          </div>
          <span style={{ fontWeight: 800, color: "#991B1B", fontSize: 15 }}>
            Order Cancelled
          </span>
          {order.cancellationDate && (
            <span style={{ fontSize: 12, color: "#7F1D1D" }}>
              • {formatCustomerDateTime(order.cancellationDate)}
            </span>
          )}
        </div>
        <p style={{ fontSize: 13.5, color: "#7F1D1D", margin: "0 0 10px", lineHeight: 1.5 }}>
          We’ve received your cancellation request. The CLASPO team will review it shortly and update you about the next steps.
        </p>
        {(order.cancellationReason || order.rejectionReason) && (
          <div
            style={{
              background: "#FFFFFF",
              padding: "10px 14px",
              borderRadius: 8,
              border: "1px solid #FCA5A5",
              fontSize: 13,
              color: "#991B1B",
            }}
          >
            <strong>Reason: </strong>
            <span>{order.cancellationReason || order.rejectionReason}</span>
          </div>
        )}
      </div>
    )
  }

  // 2. Pending status display
  if (currentStatus === "Pending") {
    return (
      <div
        style={{
          marginTop: 18,
          background: "#FFFBEB",
          border: "1px solid #FDE68A",
          borderRadius: 12,
          padding: "16px 20px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              background: "#FEF3C7",
              color: "#D97706",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
              fontSize: 14,
            }}
          >
            ⏳
          </div>
          <div>
            <div style={{ fontWeight: 700, color: "#92400E", fontSize: 14 }}>
              Order Received — Awaiting Confirmation
            </div>
            <div style={{ fontSize: 12.5, color: "#B45309", marginTop: 2 }}>
              Your order has been placed. Real-time fulfillment tracking will begin once our store manager accepts the order.
            </div>
          </div>
        </div>
      </div>
    )
  }

  // 3. Accepted through Collected timeline
  const currentIdx = LIFECYCLE_ORDER.indexOf(currentStatus)
  const historyList = order.history || []

  // Check if expected delivery info is actually available
  const expectedDelivery = (order as any).expectedDelivery || (order as any).estimatedDelivery

  return (
    <div style={{ marginTop: 22 }}>
      {/* Expected Delivery Banner (only shown if actually available) */}
      {expectedDelivery && (
        <div
          style={{
            padding: "10px 16px",
            background: "#EFF6FF",
            border: "1px solid #BFDBFE",
            borderRadius: 8,
            marginBottom: 20,
            fontSize: 13,
            color: "#1E40AF",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <span>📅</span>
          <span>
            <strong>Expected Delivery:</strong> {expectedDelivery}
          </span>
        </div>
      )}

      {/* Visual Tracking Sequence */}
      <div style={{ position: "relative", paddingLeft: 8 }}>
        {TRACKING_STEPS.map((stage, idx) => {
          const stageIdx = LIFECYCLE_ORDER.indexOf(stage.key)
          const isDone = currentIdx > stageIdx
          const isActive = currentIdx === stageIdx
          const isUpcoming = currentIdx < stageIdx

          // Timestamp lookup
          const stageHistory = historyList.find((h) => h.newStatus === stage.key)
          const timestamp = order[stage.field] || stageHistory?.changedAt

          const isLast = idx === TRACKING_STEPS.length - 1

          return (
            <div
              key={stage.key}
              style={{
                display: "flex",
                gap: 16,
                position: "relative",
                paddingBottom: isLast ? 0 : 24,
              }}
            >
              {/* Vertical connector line */}
              {!isLast && (
                <div
                  style={{
                    position: "absolute",
                    left: 15,
                    top: 32,
                    bottom: 0,
                    width: 2,
                    background: isDone ? "#059669" : "#E5E7EB",
                  }}
                />
              )}

              {/* Node indicator */}
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: "50%",
                  background: isDone ? "#059669" : isActive ? "#2563EB" : "#F3F4F6",
                  border: `2px solid ${isDone ? "#059669" : isActive ? "#2563EB" : "#D1D5DB"}`,
                  color: isDone || isActive ? "#FFFFFF" : "#9CA3AF",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: isDone ? 14 : 12,
                  fontWeight: 800,
                  flexShrink: 0,
                  zIndex: 1,
                  boxShadow: isActive ? "0 0 0 4px rgba(37, 99, 235, 0.15)" : "none",
                }}
              >
                {isDone ? "✓" : isActive ? "●" : idx + 1}
              </div>

              {/* Step info */}
              <div style={{ flex: 1, paddingTop: 4 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <span
                    style={{
                      fontSize: 14,
                      fontWeight: isActive ? 800 : isDone ? 700 : 500,
                      color: isActive ? "#1D4ED8" : isDone ? "#111827" : "#9CA3AF",
                    }}
                  >
                    {stage.label}
                  </span>
                  {isActive && (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: "1px 8px",
                        borderRadius: 999,
                        background: "#EFF6FF",
                        color: "#1D4ED8",
                      }}
                    >
                      In Progress
                    </span>
                  )}
                  {isDone && (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: "1px 8px",
                        borderRadius: 999,
                        background: "#ECFDF5",
                        color: "#065F46",
                      }}
                    >
                      Completed
                    </span>
                  )}
                </div>

                {/* Completed / Active Timestamp */}
                {(isDone || isActive) && timestamp ? (
                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 3 }}>
                    Completed on {formatCustomerDateTime(timestamp)}
                  </div>
                ) : isUpcoming ? (
                  <div style={{ fontSize: 12, color: "#9CA3AF", marginTop: 3 }}>
                    Upcoming stage
                  </div>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function OrderCard({
  order,
  orderReturns,
  onOpenReturn,
  onOpenCancel,
  onViewInvoice,
}: {
  order: EnrichedCustomerOrder
  orderReturns: ReturnRequestRecord[]
  onOpenReturn: (order: EnrichedCustomerOrder, items: ParsedOrderProduct[]) => void
  onOpenCancel: (order: EnrichedCustomerOrder, items: ParsedOrderProduct[]) => void
  onViewInvoice: (orderId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const currentStatus = order.orderStatus || order.status || "Pending"
  const products = parseCustomerOrderProducts(order.items || order.product)
  const totalAmount = order.totalAmount || order.amount || 0
  const hasActiveOrCompletedCancel = orderReturns.some(
    (r) => r.requestType === "Cancellation" && r.returnStatus !== "Rejected"
  )
  const canCancelOrder =
    ["Pending", "Processing", "Accepted", "Packing", "Ready to Ship"].includes(currentStatus) &&
    !hasActiveOrCompletedCancel &&
    products.length > 0

  const hasCompletedReturn = orderReturns.some((r) => r.returnStatus === "Wallet Credited")
  const displayStatus =
    currentStatus === "Order Returned" || hasCompletedReturn ? "Order Returned" : currentStatus
  const hasActiveOrCompletedReturn = orderReturns.some((r) => r.returnStatus !== "Rejected")
  const canReturnOrder =
    isOrderReturnWindowActive(order) && !hasActiveOrCompletedReturn && products.length > 0

  return (
    <div
      style={{
        background: "#FFFFFF",
        border: `1px solid ${open ? "#F36B12" : "#E5E7EB"}`,
        borderRadius: 14,
        overflow: "hidden",
        transition: "border-color 0.2s ease, box-shadow 0.2s ease",
        boxShadow: open ? "0 4px 16px rgba(0,0,0,0.06)" : "0 1px 3px rgba(0,0,0,0.02)",
      }}
    >
      <div
        onClick={() => setOpen((o) => !o)}
        style={{
          padding: "20px 24px",
          cursor: "pointer",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 16,
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
            <span style={{ fontFamily: "monospace", fontSize: 13, fontWeight: 700, color: "#F36B12" }}>
              {order.orderId}
            </span>
          </div>
          <div style={{ fontWeight: 700, fontSize: 15, color: "#111827", marginBottom: 8 }}>
            {products.length > 0
              ? products.map((p) => `${p.name} × ${p.quantity}`).join(", ")
              : order.product}
          </div>
          <StatusBadge status={displayStatus} />
        </div>

        <div style={{ textAlign: "right", flexShrink: 0 }}>
          {totalAmount > 0 && (
            <div style={{ fontWeight: 800, fontSize: 19, color: "#111827" }}>
              {formatPrice(totalAmount)}
            </div>
          )}
          <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
            {formatCustomerDateTime(order.createdAt)}
          </div>
          <div style={{ fontSize: 14, color: "#9CA3AF", marginTop: 6 }}>
            {open ? "▲ Hide tracking" : "▼ Track order"}
          </div>
        </div>
      </div>

      {open && (
        <div style={{ padding: "0 24px 24px", borderTop: "1px solid #F3F4F6" }}>
          {/* Visual Tracking Timeline */}
          <OrderTrackingTimeline order={order} />

          {/* Delhivery Shipment & AWB Tracking Info */}
          {(order.awbNumber || order.bookingStatus === "Failed" || order.lastTrackingEvent) && (
            <div
              style={{
                marginTop: 18,
                padding: "14px 16px",
                borderRadius: 10,
                background: order.bookingStatus === "Failed" ? "#FEF2F2" : "#F8FAFC",
                border: `1px solid ${order.bookingStatus === "Failed" ? "#FECACA" : "#E2E8F0"}`,
                fontSize: 13,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
                <strong style={{ color: "#111827" }}>
                  Courier: {order.courierName || order.shippingProvider || "Delhivery"}
                </strong>
                {order.awbNumber && (
                  <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#1D4ED8" }}>
                    AWB: {order.awbNumber}
                  </span>
                )}
              </div>
              {order.shipmentStatus && (
                <div style={{ color: "#374151", marginBottom: 4 }}>
                  <strong>Shipment Status:</strong> {order.shipmentStatus}
                </div>
              )}
              {order.lastTrackingEvent && (
                <div style={{ color: "#4B5563", marginBottom: 4 }}>
                  <strong>Latest Update:</strong> {order.lastTrackingEvent}
                </div>
              )}
              {order.pickupDate && (
                <div style={{ color: "#4B5563", marginBottom: 4 }}>
                  <strong>Picked Up:</strong> {formatCustomerDateTime(order.pickupDate)}
                </div>
              )}
              {order.deliveryDate && (
                <div style={{ color: "#059669", fontWeight: 600, marginBottom: 4 }}>
                  <strong>Delivered:</strong> {formatCustomerDateTime(order.deliveryDate)}
                </div>
              )}
              {order.bookingStatus === "Failed" && (
                <div style={{ color: "#B91C1C", fontWeight: 600 }}>
                  Shipment booking is being retried by our fulfillment team.
                </div>
              )}
              {order.cancellationStatus === "Cancelled" && (
                <div style={{ color: "#991B1B", fontWeight: 600, marginTop: 4 }}>
                  Shipment Cancelled{order.cancellationReason ? ` — ${order.cancellationReason}` : ""}
                </div>
              )}
              {order.trackingUrl && (
                <div style={{ marginTop: 8 }}>
                  <a
                    href={order.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "#F36B12", fontWeight: 700, textDecoration: "underline" }}
                  >
                    Track Parcel on Delhivery ↗
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Ordered Products Breakdown */}
          {products.length > 0 && (
            <div style={{ marginTop: 24, paddingTop: 16, borderTop: "1px solid #F3F4F6" }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "#6B7280", textTransform: "uppercase", marginBottom: 8 }}>
                Items Ordered
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {products.map((p, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 13.5,
                      color: "#374151",
                    }}
                  >
                    <span>
                      {p.name} {p.color ? `(${p.color})` : ""}
                    </span>
                    <span style={{ fontWeight: 600 }}>Qty: {p.quantity}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Delivery Address (read-only) */}
          {order.shippingAddress && (
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid #F3F4F6" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#6B7280", textTransform: "uppercase", marginBottom: 4 }}>
                Delivery Address
              </div>
              <div style={{ fontSize: 13, color: "#4B5563", lineHeight: 1.5, whiteSpace: "pre-line" }}>
                {order.shippingAddress}
              </div>
            </div>
          )}

          {/* Return & Cancellation Requests Status for this Order */}
          {orderReturns.length > 0 && (
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid #F3F4F6" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#6B7280", textTransform: "uppercase", marginBottom: 8 }}>
                Return &amp; Cancellation Requests
              </div>
              <div style={{ display: "grid", gap: 8 }}>
                {orderReturns.map((ret) => {
                  const isCancel = ret.requestType === "Cancellation"
                  const creditAmt = ret.approvedAmount || ret.requestedAmount
                  return (
                    <div
                      key={ret.returnId}
                      style={{
                        padding: "10px 14px",
                        borderRadius: 10,
                        background: ret.returnStatus === "Wallet Credited" ? "#ECFDF5" : ret.returnStatus === "Rejected" ? "#FEF2F2" : "#F8FAFC",
                        border: `1px solid ${ret.returnStatus === "Wallet Credited" ? "#A7F3D0" : ret.returnStatus === "Rejected" ? "#FECACA" : "#E5E7EB"}`,
                        fontSize: 13,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 700, color: "#111827" }}>
                          {ret.returnId} • {isCancel ? "Full Order Cancellation" : `Qty: ${ret.returnQuantity}`} ({ret.returnReason})
                        </span>
                        <span style={{ fontWeight: 800, color: ret.returnStatus === "Wallet Credited" ? "#059669" : ret.returnStatus === "Rejected" ? "#DC2626" : "#D97706" }}>
                          {getRequestDisplayStatus(ret)}
                        </span>
                      </div>
                      {ret.returnStatus === "Wallet Credited" && creditAmt > 0 && (
                        <div style={{ marginTop: 6, color: "#065F46", fontWeight: 600 }}>
                          {formatPrice(creditAmt)} credited to your CLASPO Wallet.{" "}
                          <Link href="/wallet" style={{ color: "#047857", textDecoration: "underline" }}>
                            View Wallet
                          </Link>
                        </div>
                      )}
                      {ret.managerRemarks && (
                        <div style={{ marginTop: 4, color: "#4B5563" }}>
                          Remarks: {ret.managerRemarks}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid #F3F4F6", display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => onViewInvoice(order.orderId)}
              style={{
                padding: "9px 16px",
                borderRadius: 8,
                border: "1px solid #D1D5DB",
                background: "#FFFFFF",
                color: "#17191C",
                fontSize: 13.5,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              View Tax Invoice
            </button>
            <a
              href={`/api/invoice?orderId=${encodeURIComponent(order.orderId)}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: "9px 16px",
                borderRadius: 8,
                border: "1.5px solid #F36B12",
                background: "#FFF7ED",
                color: "#D9570A",
                fontSize: 13.5,
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              Download Invoice PDF
            </a>
            {canCancelOrder && (
              <button
                type="button"
                onClick={() => onOpenCancel(order, products)}
                style={{
                  padding: "9px 16px",
                  borderRadius: 8,
                  border: "1.5px solid #FCA5A5",
                  background: "#FEF2F2",
                  color: "#DC2626",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Cancel Order
              </button>
            )}
            {canReturnOrder && (
              <button
                type="button"
                onClick={() => onOpenReturn(order, products)}
                style={{
                  padding: "9px 18px",
                  borderRadius: 8,
                  border: "1.5px solid #F36B12",
                  background: "#FFF7ED",
                  color: "#D9570A",
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Return Order
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function TrackOrderClient() {
  const { data: session, status } = useSession()
  const [orders, setOrders] = useState<EnrichedCustomerOrder[]>([])
  const [ordersPagination, setOrdersPagination] = useState<PaginationMeta>(() =>
    buildPaginationMeta(0, 1, 10)
  )
  const [returns, setReturns] = useState<ReturnRequestRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  // Unified Return / Cancellation modal state
  const [returnModalOrder, setReturnModalOrder] = useState<EnrichedCustomerOrder | null>(null)
  const [returnModalItems, setReturnModalItems] = useState<ParsedOrderProduct[]>([])
  const [modalRequestType, setModalRequestType] = useState<"Return" | "Cancellation">("Return")
  const [returnReason, setReturnReason] = useState<string>(RETURN_REASONS[0])
  const [returnDescription, setReturnDescription] = useState("")
  const [supportingImages, setSupportingImages] = useState<string[]>([])
  const [uploadingImage, setUploadingImage] = useState(false)
  const [reviewStep, setReviewStep] = useState(false)
  const [submittingReturn, setSubmittingReturn] = useState(false)
  const [returnError, setReturnError] = useState("")

  const [returnSuccess, setReturnSuccess] = useState("")
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null)

  const loadOrdersAndReturns = useCallback(async (targetPage = 1) => {
    if (!session?.user?.email) return
    setLoading(true)
    setError("")
    try {
      const [ordersRes, returnsRes] = await Promise.all([
        fetch(
          `/api/orders?email=${encodeURIComponent(session.user.email)}&page=${targetPage}&limit=10`,
          { cache: "no-store" }
        ),
        fetch("/api/returns?page=1&limit=50", { cache: "no-store" }),
      ])
      const ordersData = await ordersRes.json()
      const returnsData = returnsRes.ok ? await returnsRes.json() : { returns: [] }
      setOrders(ordersData.orders ?? [])
      if (ordersData.pagination) setOrdersPagination(ordersData.pagination)
      setReturns(returnsData.returns ?? [])
    } catch {
      setError("Failed to load your orders. Please try again.")
    } finally {
      setLoading(false)
    }
  }, [session])

  useEffect(() => {
    void loadOrdersAndReturns()
  }, [loadOrdersAndReturns])

  const openReturnModal = (
    order: EnrichedCustomerOrder,
    items: ParsedOrderProduct[],
    type: "Return" | "Cancellation" = "Return"
  ) => {
    setReturnModalOrder(order)
    setReturnModalItems(items)
    setModalRequestType(type)
    setReturnReason(type === "Cancellation" ? CANCELLATION_REASONS[0] : RETURN_REASONS[0])
    setReturnDescription("")
    setSupportingImages([])
    setReviewStep(false)
    setReturnError("")
  }

  const handleUploadSupportingImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (supportingImages.length >= 5) {
      setReturnError("Maximum 5 supporting images allowed.")
      return
    }
    setUploadingImage(true)
    setReturnError("")
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/returns/upload", { method: "POST", body: fd })
      const data = await res.json()
      if (!res.ok || !data.url) throw new Error(data.error || "Upload failed")
      setSupportingImages((prev) => [...prev, data.url])
    } catch (err: any) {
      setReturnError(err?.message || "Failed to upload image.")
    } finally {
      setUploadingImage(false)
      e.target.value = ""
    }
  }

  const handleSubmitReturn = async () => {
    if (!returnModalOrder) return
    setSubmittingReturn(true)
    setReturnError("")
    try {
      const res = await fetch("/api/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: returnModalOrder.orderId,
          requestType: modalRequestType,
          returnReason,
          returnDescription,
          supportingImages,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(
          data.error ||
            (modalRequestType === "Cancellation"
              ? "Failed to submit cancellation request."
              : "Failed to submit return request.")
        )
      }
      setReturnSuccess(
        modalRequestType === "Cancellation"
          ? `Cancellation request ${data.returnRequest.returnId} submitted for Order ${returnModalOrder.orderId}. Our team will review it shortly.`
          : `Return request ${data.returnRequest.returnId} submitted for full Order ${returnModalOrder.orderId}. Our team will review it shortly.`
      )
      setReturnModalOrder(null)
      await loadOrdersAndReturns()
    } catch (err: any) {
      setReturnError(err?.message || "Failed to submit return request.")
    } finally {
      setSubmittingReturn(false)
    }
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        paddingTop: 120,
        paddingBottom: 80,
        background: "#FAFAFA",
        fontFamily: "var(--font-dm-sans, system-ui)",
      }}
    >
      <div className="W" style={{ maxWidth: 740 }}>
        {/* Header */}
        <div style={{ marginBottom: 40 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 800,
              color: "#F36B12",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              marginBottom: 10,
            }}
          >
            SHIPMENT TRACKING
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 900, color: "#111827", margin: "0 0 10px" }}>
            Track Your Orders
          </h1>
          <p style={{ fontSize: 14.5, color: "#6B7280", margin: 0, lineHeight: 1.5 }}>
            Real-time fulfillment tracking from order acceptance through packaging, shipping, and collection.
          </p>
        </div>

        {status === "loading" && (
          <div style={{ padding: "40px 0", textAlign: "center" }}>
            <ClaspoLoader size={180} message="Loading your profile…" />
          </div>
        )}

        {status === "unauthenticated" && (
          <div
            style={{
              background: "#FFFFFF",
              border: "1px solid #E5E7EB",
              borderRadius: 16,
              padding: 48,
              textAlign: "center",
              boxShadow: "0 2px 12px rgba(0,0,0,0.03)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 20 }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="#F36B12" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="56" height="56">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              </svg>
            </div>
            <h2 style={{ fontWeight: 800, fontSize: 20, marginBottom: 8, color: "#111827" }}>
              Sign in to track your order
            </h2>
            <p style={{ color: "#6B7280", fontSize: 14, marginBottom: 28, maxWidth: 420, margin: "0 auto 28px" }}>
              We use your account email to match your orders securely.
            </p>
            <button
              type="button"
              onClick={() => signIn("google")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 12,
                padding: "14px 28px",
                background: "#F36B12",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 12,
                fontSize: 15,
                fontWeight: 700,
                cursor: "pointer",
                boxShadow: "0 4px 16px rgba(243, 107, 18, 0.3)",
              }}
            >
              <svg width="20" height="20" viewBox="0 0 48 48">
                <path fill="#FFC107" d="M43.6 20H24v8h11.3C33.8 33.9 29.4 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6-6C34.5 5.1 29.5 3 24 3 12.4 3 3 12.4 3 24s9.4 21 21 21c10.9 0 20.4-7.9 20.4-21 0-1.4-.1-2.7-.4-4z"/>
                <path fill="#FF3D00" d="M6.3 14.7l7 5.1C15.1 15.7 19.2 13 24 13c3.1 0 5.9 1.1 8.1 2.9l6-6C34.5 5.1 29.5 3 24 3 16.3 3 9.6 7.9 6.3 14.7z"/>
                <path fill="#4CAF50" d="M24 45c5.4 0 10.3-1.9 14.1-5.1l-6.5-5.5C29.6 36 26.9 37 24 37c-5.3 0-9.8-3.1-11.3-7.5l-7 5.4C9.6 41.1 16.3 45 24 45z"/>
                <path fill="#1976D2" d="M43.6 20H24v8h11.3c-.9 2.5-2.5 4.5-4.6 6l6.5 5.5C40.9 36.2 44 30.6 44 24c0-1.4-.1-2.7-.4-4z"/>
              </svg>
              Continue with Google
            </button>
          </div>
        )}

        {status === "authenticated" && (
          <div>
            {/* Authenticated user pill */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "#FFFFFF",
                border: "1px solid #E5E7EB",
                borderRadius: 12,
                padding: "12px 18px",
                marginBottom: 28,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {session.user?.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={session.user.image}
                    alt=""
                    style={{ width: 34, height: 34, borderRadius: "50%" }}
                  />
                ) : (
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: "50%",
                      background: "#F3F4F6",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 700,
                      color: "#4B5563",
                    }}
                  >
                    {(session.user?.name || session.user?.email || "U")[0].toUpperCase()}
                  </div>
                )}
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5, color: "#111827" }}>
                    {session.user?.name || "Customer"}
                  </div>
                  <div style={{ fontSize: 12, color: "#6B7280" }}>{session.user?.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  customerSignOut({
                    userId: (session.user as any)?.id || session.user?.email?.toLowerCase(),
                    callbackUrl: "/login",
                  })
                }
                style={{
                  padding: "6px 12px",
                  background: "transparent",
                  border: "1px solid #E5E7EB",
                  borderRadius: 6,
                  color: "#6B7280",
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                Sign Out
              </button>
            </div>

            {loading && (
              <div style={{ padding: "40px 0", textAlign: "center" }}>
                <ClaspoLoader size={180} message="Loading your orders…" />
              </div>
            )}

            {error && (
              <div
                style={{
                  padding: "14px 18px",
                  background: "#FEF2F2",
                  border: "1px solid #FECACA",
                  borderRadius: 12,
                  color: "#991B1B",
                  fontSize: 14,
                  marginBottom: 20,
                }}
              >
                {error}
              </div>
            )}

            {!loading && !error && orders.length === 0 && (
              <div
                style={{
                  textAlign: "center",
                  padding: "60px 20px",
                  background: "#FFFFFF",
                  border: "1px solid #E5E7EB",
                  borderRadius: 16,
                }}
              >
                <div style={{ fontSize: 40, marginBottom: 12 }}>📦</div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: "#111827", margin: "0 0 6px" }}>
                  No orders found
                </h3>
                <p style={{ fontSize: 14, color: "#6B7280", margin: 0 }}>
                  We could not find any orders associated with {session.user?.email}.
                </p>
              </div>
            )}

            {!loading && orders.length > 0 && (
              <div style={{ display: "grid", gap: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                  <div style={{ fontSize: 13, color: "#6B7280", fontWeight: 600 }}>
                    Showing {ordersPagination.startIndex}–{ordersPagination.endIndex} of {ordersPagination.total} order{ordersPagination.total !== 1 ? "s" : ""}
                  </div>
                  <Link href="/wallet" style={{ fontSize: 13, fontWeight: 700, color: "#F36B12", textDecoration: "none" }}>
                    CLASPO Wallet &amp; Credits →
                  </Link>
                </div>
                {returnSuccess && (
                  <div style={{ padding: "14px 18px", background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: 12, color: "#065F46", fontSize: 14, fontWeight: 600 }}>
                    {returnSuccess}
                  </div>
                )}
                {orders.map((order) => (
                  <OrderCard
                    key={order.orderId}
                    order={order}
                    orderReturns={returns.filter((r) => r.orderId === order.orderId)}
                    onOpenReturn={(ord, items) => openReturnModal(ord, items, "Return")}
                    onOpenCancel={(ord, items) => openReturnModal(ord, items, "Cancellation")}
                    onViewInvoice={(id) => setInvoiceOrderId(id)}
                  />
                ))}
                <div style={{ borderRadius: 12, overflow: "hidden", border: "1px solid #E5E7EB" }}>
                  <PaginationControls
                    pagination={ordersPagination}
                    loading={loading}
                    itemLabel="orders"
                    onPageChange={(nextPage) => void loadOrdersAndReturns(nextPage)}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Return Request Modal */}
      {returnModalOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Return Order Request"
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
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: 16,
              maxWidth: 540,
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: 24,
              boxShadow: "0 20px 50px rgba(0,0,0,0.2)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h2 style={{ fontSize: 19, fontWeight: 800, color: "#111827", margin: 0 }}>
                {modalRequestType === "Cancellation"
                  ? reviewStep
                    ? "Review Cancellation Details"
                    : "Request Order Cancellation"
                  : reviewStep
                  ? "Review Return Details"
                  : "Request a Return"}
              </h2>
              <button
                type="button"
                onClick={() => setReturnModalOrder(null)}
                style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#6B7280" }}
                aria-label="Close return modal"
              >
                ×
              </button>
            </div>

            <div style={{ fontSize: 13, color: "#6B7280", marginBottom: 16 }}>
              Order ID: <strong style={{ color: "#111827" }}>{returnModalOrder.orderId}</strong>
            </div>

            {returnError && (
              <div style={{ padding: "10px 14px", background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 8, color: "#DC2626", fontSize: 13, marginBottom: 14 }}>
                {returnError}
              </div>
            )}

            {(() => {
              const isCancel = modalRequestType === "Cancellation"
              const isPaid = (returnModalOrder.paymentStatus || "").trim().toLowerCase() === "paid"
              const eligibleReturnAmount = calculateEligibleRefundAmount({
                order: returnModalOrder,
                requestType: modalRequestType,
              })

              const orderItemsPreview = (
                <div style={{ display: "grid", gap: 8, padding: 12, background: "#F9FAFB", borderRadius: 10, border: "1px solid #E5E7EB" }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: "#6B7280", textTransform: "uppercase" }}>
                    Full Order Items ({returnModalItems.length})
                  </div>
                  {returnModalItems.map((it, idx) => (
                    <div key={idx} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        {it.imageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={it.imageUrl} alt="" style={{ width: 42, height: 42, objectFit: "cover", borderRadius: 6 }} />
                        )}
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: "#111827" }}>{it.name}</div>
                          <div style={{ fontSize: 12, color: "#6B7280" }}>
                            {it.packLabel ? `Pack: ${it.packLabel}` : "Standard"}
                            {it.color ? ` • Colour: ${it.color}` : ""}
                          </div>
                        </div>
                      </div>
                      <span style={{ fontWeight: 700, fontSize: 13, color: "#374151" }}>Qty: {it.quantity}</span>
                    </div>
                  ))}
                  <div style={{ borderTop: "1px solid #E5E7EB", paddingTop: 8, display: "flex", justifyContent: "space-between", fontSize: 13.5, fontWeight: 800, color: "#111827" }}>
                    <span>{isCancel ? "Eligible Wallet Refund Amount" : "Eligible Full-Order Return Amount"}</span>
                    <span style={{ color: "#F36B12" }}>
                      {isCancel && !isPaid ? "₹0 (Unpaid COD)" : formatPrice(eligibleReturnAmount)}
                    </span>
                  </div>
                </div>
              )

              if (reviewStep) {
                return (
                  <div style={{ display: "grid", gap: 12, fontSize: 14 }}>
                    {orderItemsPreview}
                    <div><strong>Reason:</strong> {returnReason}</div>
                    <div><strong>Details:</strong> {returnDescription}</div>
                    {supportingImages.length > 0 && (
                      <div>
                        <strong>Supporting Images ({supportingImages.length}):</strong>
                        <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                          {supportingImages.map((url, idx) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={idx} src={url} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 6, border: "1px solid #E5E7EB" }} />
                          ))}
                        </div>
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 12 }}>
                      <button
                        type="button"
                        onClick={() => setReviewStep(false)}
                        style={{ padding: "10px 16px", borderRadius: 8, border: "1px solid #D1D5DB", background: "#FFFFFF", cursor: "pointer", fontWeight: 600 }}
                      >
                        Back &amp; Edit
                      </button>
                      <button
                        type="button"
                        disabled={submittingReturn}
                        onClick={handleSubmitReturn}
                        style={{ padding: "10px 18px", borderRadius: 8, border: "none", background: "#F36B12", color: "#FFFFFF", cursor: "pointer", fontWeight: 700 }}
                      >
                        {submittingReturn
                          ? "Submitting…"
                          : isCancel
                          ? "Confirm & Submit Cancellation"
                          : "Confirm & Submit Full Return"}
                      </button>
                    </div>
                  </div>
                )
              }

              const reasonOptions = isCancel ? CANCELLATION_REASONS : RETURN_REASONS

              return (
                <div style={{ display: "grid", gap: 14 }}>
                  <div style={{ padding: "8px 12px", borderRadius: 8, background: "#FFF7ED", border: "1px solid #FED7AA", fontSize: 12.5, color: "#9A3412", fontWeight: 600 }}>
                    {isCancel
                      ? "Full-order cancellation: All items in this order will be included. If approved and paid online/wallet, the eligible amount is credited to your CLASPO Wallet."
                      : "Full-order return: All items and quantities in this order will be included. Approved returns are credited to your CLASPO Wallet."}
                  </div>

                  {orderItemsPreview}

                  <div>
                    <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                      {isCancel ? "Reason for Cancellation" : "Reason for Return"}
                    </label>
                    <select
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 13.5 }}
                    >
                      {reasonOptions.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                      {isCancel ? "Additional Details" : "Detailed Description"}
                    </label>
                    <textarea
                      rows={3}
                      value={returnDescription}
                      onChange={(e) => setReturnDescription(e.target.value)}
                      placeholder={
                        isCancel
                          ? "Please share additional details for your cancellation request…"
                          : "Describe the issue with the product…"
                      }
                      style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 13.5, resize: "vertical" }}
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                      Supporting Images (optional, up to 5)
                    </label>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingImage || supportingImages.length >= 5}
                      onChange={handleUploadSupportingImage}
                    />
                    {uploadingImage && <span style={{ fontSize: 12, color: "#6B7280", marginLeft: 8 }}>Uploading…</span>}
                    {supportingImages.length > 0 && (
                      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                        {supportingImages.map((url, idx) => (
                          <div key={idx} style={{ position: "relative" }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={url} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 6, border: "1px solid #E5E7EB" }} />
                            <button
                              type="button"
                              onClick={() => setSupportingImages((prev) => prev.filter((_, i) => i !== idx))}
                              style={{ position: "absolute", top: -6, right: -6, width: 18, height: 18, borderRadius: "50%", border: "none", background: "#DC2626", color: "#FFFFFF", fontSize: 11, cursor: "pointer" }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
                    <button
                      type="button"
                      onClick={() => setReturnModalOrder(null)}
                      style={{ padding: "10px 16px", borderRadius: 8, border: "1px solid #D1D5DB", background: "#FFFFFF", cursor: "pointer", fontWeight: 600 }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (returnDescription.trim().length < 5) {
                          setReturnError("Please enter a description of at least 5 characters.")
                          return
                        }
                        setReturnError("")
                        setReviewStep(true)
                      }}
                      style={{ padding: "10px 18px", borderRadius: 8, border: "none", background: "#F36B12", color: "#FFFFFF", cursor: "pointer", fontWeight: 700 }}
                    >
                      Review Request
                    </button>
                  </div>
                </div>
              )
            })()}
          </div>
        </div>
      )}
      <GstInvoiceModal
        orderId={invoiceOrderId}
        onClose={() => setInvoiceOrderId(null)}
      />
    </div>
  )
}

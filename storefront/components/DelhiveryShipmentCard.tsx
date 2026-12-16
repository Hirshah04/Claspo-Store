"use client"

import { useState } from "react"
import type { Order } from "@/lib/sheets"

export default function DelhiveryShipmentCard({
  order,
  onOrderUpdated,
}: {
  order: Order
  onOrderUpdated?: (updated: Order) => void
}) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState("")

  const handleRetryBooking = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch(
        `/api/product-manager/orders/${encodeURIComponent(order.orderId)}/retry-booking`,
        { method: "POST" }
      )
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Retry booking failed.")
      }
      setMsg({ type: "success", text: `Delhivery booked! AWB: ${data.awbNumber}` })
      if (data.order && onOrderUpdated) onOrderUpdated(data.order)
    } catch (err: any) {
      setMsg({ type: "error", text: err?.message || "Retry booking failed." })
    } finally {
      setBusy(false)
    }
  }

  const handleSyncTracking = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch(
        `/api/product-manager/orders/${encodeURIComponent(order.orderId)}/sync-tracking`,
        { method: "POST" }
      )
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Tracking sync failed.")
      }
      setMsg({
        type: "success",
        text: `Synced: ${data.classification?.shipmentStatus || "Updated"}`,
      })
      if (data.order && onOrderUpdated) onOrderUpdated(data.order)
    } catch (err: any) {
      setMsg({ type: "error", text: err?.message || "Tracking sync failed." })
    } finally {
      setBusy(false)
    }
  }

  const handleCancelShipment = async () => {
    const cleanReason = cancelReason.trim()
    if (cleanReason.length < 3) {
      setMsg({ type: "error", text: "Please enter a cancellation reason (at least 3 characters)." })
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch(
        `/api/product-manager/orders/${encodeURIComponent(order.orderId)}/cancel-shipment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cancellationReason: cleanReason }),
        }
      )
      const data = await res.json()
      if (data.order && onOrderUpdated) onOrderUpdated(data.order)
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Delhivery rejected the cancellation request.")
      }
      setMsg({
        type: "success",
        text: data.isRto
          ? `RTO / Cancellation confirmed by Delhivery (${data.apiMessage}).`
          : `Shipment cancelled via Delhivery (${data.apiMessage}).`,
      })
      setCancelOpen(false)
      setCancelReason("")
    } catch (err: any) {
      setMsg({ type: "error", text: err?.message || "Shipment cancellation failed." })
    } finally {
      setBusy(false)
    }
  }

  const bookingStatus = order.bookingStatus || (order.awbNumber ? "Booked" : "Pending")
  const canCancelShipment =
    Boolean(order.awbNumber) &&
    bookingStatus === "Booked" &&
    order.orderStatus !== "Cancelled" &&
    order.cancellationStatus !== "Cancelled"

  return (
    <div
      style={{
        background: "#F8FAFC",
        border: "1px solid #E2E8F0",
        borderRadius: 12,
        padding: "16px 18px",
        marginBottom: 18,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "#0F172A", textTransform: "uppercase", letterSpacing: "0.04em" }}>
          Delhivery One Shipment
        </div>
        <span
          style={{
            fontSize: 11.5,
            fontWeight: 800,
            padding: "3px 10px",
            borderRadius: 999,
            background:
              order.cancellationStatus === "Cancelled"
                ? "#FEF2F2"
                : bookingStatus === "Booked"
                ? "#ECFDF5"
                : bookingStatus === "Failed"
                ? "#FEF2F2"
                : "#FFF7ED",
            color:
              order.cancellationStatus === "Cancelled"
                ? "#DC2626"
                : bookingStatus === "Booked"
                ? "#059669"
                : bookingStatus === "Failed"
                ? "#DC2626"
                : "#C2410C",
          }}
        >
          {order.cancellationStatus === "Cancelled" ? "Cancelled" : `Booking: ${bookingStatus}`}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, fontSize: 13, color: "#334155" }}>
        <div>
          <span style={{ color: "#64748B", fontSize: 11.5, display: "block" }}>AWB Number</span>
          <strong style={{ fontFamily: "monospace" }}>{order.awbNumber || "Not assigned"}</strong>
        </div>
        <div>
          <span style={{ color: "#64748B", fontSize: 11.5, display: "block" }}>Courier</span>
          <strong>{order.courierName || order.shippingProvider || "Delhivery"}</strong>
        </div>
        <div>
          <span style={{ color: "#64748B", fontSize: 11.5, display: "block" }}>Shipment Status</span>
          <strong>{order.shipmentStatus || "Pending"}</strong>
        </div>
        {order.pickupDate && (
          <div>
            <span style={{ color: "#64748B", fontSize: 11.5, display: "block" }}>Pickup Date</span>
            <strong>{new Date(order.pickupDate).toLocaleString("en-IN")}</strong>
          </div>
        )}
        {order.deliveryDate && (
          <div>
            <span style={{ color: "#64748B", fontSize: 11.5, display: "block" }}>Delivery Date</span>
            <strong>{new Date(order.deliveryDate).toLocaleString("en-IN")}</strong>
          </div>
        )}
      </div>

      {order.lastTrackingEvent && (
        <div style={{ marginTop: 10, fontSize: 12.5, color: "#475569" }}>
          <strong>Latest Tracking Event:</strong> {order.lastTrackingEvent}
        </div>
      )}

      {order.bookingError && (
        <div style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#B91C1C", fontSize: 12.5 }}>
          <strong>Booking Error:</strong> {order.bookingError}
        </div>
      )}

      {order.cancellationStatus === "Cancelled" && (
        <div style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, background: "#FFF7ED", border: "1px solid #FED7AA", color: "#9A3412", fontSize: 12.5 }}>
          <strong>Previous Shipment Cancelled</strong>
          {order.awbNumber ? ` (Previous AWB: ${order.awbNumber})` : ""}
          {order.cancellationReason ? ` — Reason: ${order.cancellationReason}` : ""}
          {order.cancellationDate ? ` (${new Date(order.cancellationDate).toLocaleString("en-IN")})` : ""}
          {order.orderStatus === "Packing" && (
            <div style={{ marginTop: 4, fontWeight: 600 }}>
              Order returned to Packing. Prepare the parcel and move to Ready to Ship to generate a new AWB.
            </div>
          )}
        </div>
      )}

      {msg && (
        <div
          style={{
            marginTop: 10,
            padding: "8px 12px",
            borderRadius: 8,
            background: msg.type === "success" ? "#ECFDF5" : "#FEF2F2",
            color: msg.type === "success" ? "#065F46" : "#B91C1C",
            fontSize: 12.5,
            fontWeight: 600,
          }}
        >
          {msg.text}
        </div>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
        {order.trackingUrl && (
          <a
            href={order.trackingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="pm-btn pm-btn-secondary"
            style={{ fontSize: 12.5, padding: "6px 12px" }}
          >
            Track on Delhivery ↗
          </a>
        )}
        {order.awbNumber && (
          <button
            type="button"
            disabled={busy}
            onClick={handleSyncTracking}
            className="pm-btn pm-btn-secondary"
            style={{ fontSize: 12.5, padding: "6px 12px" }}
          >
            {busy ? "Syncing…" : "Sync Tracking"}
          </button>
        )}
        {((!order.awbNumber && order.cancellationStatus !== "Cancelled") || bookingStatus === "Failed") &&
          order.orderStatus !== "Rejected" &&
          order.orderStatus !== "Cancelled" && (
            <button
              type="button"
              disabled={busy}
              onClick={handleRetryBooking}
              className="pm-btn pm-btn-primary"
              style={{ fontSize: 12.5, padding: "6px 12px" }}
            >
              {busy ? "Booking…" : bookingStatus === "Failed" ? "Retry Delhivery Booking" : "Book Delhivery Now"}
            </button>
          )}
        {canCancelShipment && !cancelOpen && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setCancelOpen(true)
              setMsg(null)
            }}
            className="pm-btn pm-btn-danger"
            style={{ fontSize: 12.5, padding: "6px 12px" }}
          >
            Cancel Shipment
          </button>
        )}
      </div>

      {cancelOpen && canCancelShipment && (
        <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: "#FFFFFF", border: "1px solid #FCA5A5" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#991B1B", marginBottom: 6 }}>
            Confirm Delhivery Shipment Cancellation (AWB: {order.awbNumber})
          </div>
          <div style={{ fontSize: 12, color: "#475569", marginBottom: 8 }}>
            Current Shipment Status: <strong>{order.shipmentStatus || "Awaiting Pickup"}</strong>. CLASPO will update the order to Cancelled only after Delhivery confirms.
          </div>
          <textarea
            rows={2}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Enter cancellation reason (required)…"
            className="pm-input"
            style={{ width: "100%", marginBottom: 10, fontSize: 12.5 }}
          />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCancelOpen(false)
                setCancelReason("")
              }}
              className="pm-btn pm-btn-secondary"
              style={{ fontSize: 12, padding: "5px 12px" }}
            >
              Keep Shipment
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleCancelShipment}
              className="pm-btn pm-btn-danger"
              style={{ fontSize: 12, padding: "5px 12px" }}
            >
              {busy ? "Requesting Cancellation…" : "Confirm Cancel Shipment"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

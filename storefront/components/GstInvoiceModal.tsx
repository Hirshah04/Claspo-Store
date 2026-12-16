"use client"

import { useEffect, useState } from "react"
import {
  buildDetailedCalculationRows,
  formatInvoiceCurrency,
  formatInvoicePercent,
  type GstInvoiceData,
} from "@/lib/gst-invoice"

interface GstInvoiceModalProps {
  orderId: string | null
  onClose: () => void
}

function fmtDate(iso?: string): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  })
}

export default function GstInvoiceModal({ orderId, onClose }: GstInvoiceModalProps) {
  const [invoice, setInvoice] = useState<GstInvoiceData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!orderId) return
    let active = true
    setLoading(true)
    setError("")
    setInvoice(null)

    fetch(`/api/invoice?orderId=${encodeURIComponent(orderId)}&format=json`)
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load GST invoice")
        }
        if (active) setInvoice(data.invoice)
      })
      .catch((err: any) => {
        if (active) setError(err?.message || "Failed to load GST invoice")
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [orderId])

  if (!orderId) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="GST Tax Invoice Preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(17, 24, 39, 0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        overflowY: "auto",
      }}
    >
      <div
        style={{
          background: "#FFFFFF",
          borderRadius: 14,
          width: "100%",
          maxWidth: 940,
          maxHeight: "92vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 60px rgba(0,0,0,0.28)",
        }}
      >
        {/* Top Toolbar (hidden in print) */}
        <div
          className="no-print"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            padding: "14px 20px",
            borderBottom: "1px solid #E5E7EB",
            background: "#F9FAFB",
          }}
        >
          <div style={{ fontWeight: 800, fontSize: 15, color: "#17191C" }}>
            GST Tax Invoice {invoice?.invoiceNumber ? `• ${invoice.invoiceNumber}` : ""}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {invoice && (
              <>
                <a
                  href={`/api/invoice?orderId=${encodeURIComponent(orderId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    padding: "8px 14px",
                    borderRadius: 8,
                    background: "#F36B12",
                    color: "#FFFFFF",
                    fontSize: 13,
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  style={{
                    padding: "8px 14px",
                    borderRadius: 8,
                    background: "#FFFFFF",
                    border: "1px solid #D1D5DB",
                    color: "#374151",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Print
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "8px 12px",
                borderRadius: 8,
                background: "#FFFFFF",
                border: "1px solid #D1D5DB",
                color: "#374151",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Close
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: "24px", overflowY: "auto", flex: 1 }}>
          {loading && (
            <div style={{ textAlign: "center", padding: "48px 16px", color: "#6B7280", fontSize: 14 }}>
              Loading GST Tax Invoice…
            </div>
          )}

          {error && (
            <div
              style={{
                padding: "14px 16px",
                borderRadius: 10,
                background: "#FEF2F2",
                border: "1px solid #FCA5A5",
                color: "#DC2626",
                fontSize: 13.5,
                fontWeight: 600,
              }}
            >
              {error}
            </div>
          )}

          {invoice && (
            <div style={{ color: "#17191C", fontSize: 13 }}>
              {/* Brand Header */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  flexWrap: "wrap",
                  gap: 16,
                  paddingBottom: 16,
                  borderBottom: "2px solid #F36B12",
                }}
              >
                <div>
                  <div style={{ fontSize: 22, fontWeight: 900, color: "#F36B12", letterSpacing: "-0.02em" }}>
                    TAX INVOICE
                  </div>
                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                    Tax Regime: IGST
                  </div>
                </div>
                <div style={{ textAlign: "right", maxWidth: 340 }}>
                  <div style={{ fontWeight: 800, fontSize: 13.5 }}>
                    Sold By: {invoice.soldBy.companyName}
                  </div>
                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 3, lineHeight: 1.45 }}>
                    {invoice.soldBy.address}
                    <br />
                    {invoice.soldBy.email} • {invoice.soldBy.phone}
                  </div>
                </div>
              </div>

              {/* Invoice & Order Meta */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 12,
                  padding: "14px 16px",
                  background: "#F9FAFB",
                  border: "1px solid #E5E7EB",
                  borderRadius: 10,
                  marginTop: 16,
                }}
              >
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase" }}>
                    Invoice Number
                  </div>
                  <div style={{ fontWeight: 800, fontFamily: "monospace", fontSize: 13.5, marginTop: 2 }}>
                    {invoice.invoiceNumber || "—"}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase" }}>
                    Invoice Date
                  </div>
                  <div style={{ fontWeight: 700, marginTop: 2 }}>{fmtDate(invoice.invoiceDate)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase" }}>
                    Order ID
                  </div>
                  <div style={{ fontWeight: 700, fontFamily: "monospace", marginTop: 2 }}>{invoice.orderId}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase" }}>
                    Order Date
                  </div>
                  <div style={{ fontWeight: 700, marginTop: 2 }}>{fmtDate(invoice.orderDate)}</div>
                </div>
                {invoice.summary.couponCode && (
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase" }}>
                      Coupon Code
                    </div>
                    <div style={{ fontWeight: 700, fontFamily: "monospace", marginTop: 2 }}>
                      {invoice.summary.couponCode}
                    </div>
                  </div>
                )}
              </div>

              {/* Billing & Shipping Addresses */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                  gap: 14,
                  marginTop: 16,
                }}
              >
                <div style={{ padding: "12px 14px", border: "1px solid #E5E7EB", borderRadius: 10 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#F36B12", textTransform: "uppercase", marginBottom: 4 }}>
                    Billing Address
                  </div>
                  <div style={{ fontWeight: 700 }}>{invoice.customerName}</div>
                  <div style={{ fontSize: 12.5, color: "#4B5563", marginTop: 3, lineHeight: 1.5 }}>
                    {invoice.billingAddress || invoice.shippingAddress || "—"}
                  </div>
                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                    {invoice.email}
                    {invoice.phoneNumber ? ` • ${invoice.phoneNumber}` : ""}
                  </div>
                  {invoice.customerGstin && (
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#17191C", marginTop: 4 }}>
                      Customer GSTIN: <span style={{ fontFamily: "monospace" }}>{invoice.customerGstin}</span>
                    </div>
                  )}
                </div>

                <div style={{ padding: "12px 14px", border: "1px solid #E5E7EB", borderRadius: 10 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#F36B12", textTransform: "uppercase", marginBottom: 4 }}>
                    Shipping Address
                  </div>
                  <div style={{ fontWeight: 700 }}>{invoice.customerName}</div>
                  <div style={{ fontSize: 12.5, color: "#4B5563", marginTop: 3, lineHeight: 1.5 }}>
                    {invoice.shippingAddress || invoice.billingAddress || "—"}
                  </div>
                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>
                    {invoice.email}
                    {invoice.phoneNumber ? ` • ${invoice.phoneNumber}` : ""}
                  </div>
                </div>
              </div>

              {/* Product Details Table (horizontally scrollable on small screens) */}
              <div style={{ overflowX: "auto", marginTop: 18, border: "1px solid #E5E7EB", borderRadius: 10 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 780, fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: "#F36B12", color: "#FFFFFF", textAlign: "left" }}>
                      <th style={{ padding: "10px 10px" }}>Product</th>
                      <th style={{ padding: "10px 10px", textAlign: "center" }}>HSN</th>
                      <th style={{ padding: "10px 8px", textAlign: "center" }}>Quantity</th>
                      <th style={{ padding: "10px 8px", textAlign: "right" }}>Gross Amount</th>
                      <th style={{ padding: "10px 8px", textAlign: "right" }}>Discount Amt</th>
                      <th style={{ padding: "10px 8px", textAlign: "right" }}>Taxable Amount</th>
                      <th style={{ padding: "10px 8px", textAlign: "center" }}>IGST (%)</th>
                      <th style={{ padding: "10px 8px", textAlign: "right" }}>IGST Amount</th>
                      <th style={{ padding: "10px 10px", textAlign: "right" }}>Net Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.items.map((item, idx) => (
                      <tr
                        key={idx}
                        style={{
                          borderTop: "1px solid #E5E7EB",
                          background: idx % 2 === 1 ? "#F9FAFB" : "#FFFFFF",
                        }}
                      >
                        <td style={{ padding: "10px 10px", fontWeight: 700 }}>{item.productName}</td>
                        <td style={{ padding: "10px 10px", color: "#4B5563", textAlign: "center", fontFamily: "monospace" }}>
                          {item.hsn || "—"}
                        </td>
                        <td style={{ padding: "10px 8px", textAlign: "center" }}>{item.quantity}</td>
                        <td style={{ padding: "10px 8px", textAlign: "right", whiteSpace: "nowrap" }}>{formatInvoiceCurrency(item.grossAmount)}</td>
                        <td style={{ padding: "10px 8px", textAlign: "right", whiteSpace: "nowrap" }}>{formatInvoiceCurrency(item.discountAmount)}</td>
                        <td style={{ padding: "10px 8px", textAlign: "right", whiteSpace: "nowrap" }}>{formatInvoiceCurrency(item.taxableValue)}</td>
                        <td style={{ padding: "10px 8px", textAlign: "center", whiteSpace: "nowrap" }}>{formatInvoicePercent(item.igstRate)}</td>
                        <td style={{ padding: "10px 8px", textAlign: "right", whiteSpace: "nowrap" }}>{formatInvoiceCurrency(item.igst)}</td>
                        <td style={{ padding: "10px 10px", textAlign: "right", fontWeight: 800, whiteSpace: "nowrap" }}>
                          {formatInvoiceCurrency(item.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Detailed Invoice Calculation */}
              <div style={{ marginTop: 20 }}>
                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 800,
                    color: "#F36B12",
                    marginBottom: 10,
                    letterSpacing: "0.01em",
                  }}
                >
                  Detailed Invoice Calculation
                </div>
                <div
                  style={{
                    border: "1px solid #E5E7EB",
                    borderRadius: 10,
                    overflow: "hidden",
                  }}
                >
                  {buildDetailedCalculationRows(invoice).map((row, idx) =>
                    row.highlight ? (
                      <div
                        key={row.label}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 12,
                          padding: "12px 16px",
                          background: "#F36B12",
                          color: "#FFFFFF",
                          fontWeight: 800,
                        }}
                      >
                        <span style={{ fontSize: 14 }}>{row.label}</span>
                        <span style={{ fontSize: 15, textAlign: "right", whiteSpace: "nowrap" }}>
                          {row.result}
                        </span>
                      </div>
                    ) : (
                      <div
                        key={row.label}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 12,
                          padding: "10px 16px",
                          borderBottom: "1px solid #E5E7EB",
                          background: idx % 2 === 1 ? "#F9FAFB" : "#FFFFFF",
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ fontWeight: 700, color: "#17191C" }}>{row.label}</span>
                        <span style={{ fontWeight: 700, color: "#17191C", textAlign: "right", whiteSpace: "nowrap" }}>
                          {row.result}
                        </span>
                      </div>
                    )
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

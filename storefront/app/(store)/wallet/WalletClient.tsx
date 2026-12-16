"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { formatPrice } from "@/lib/format"
import ClaspoLoader from "@/components/ClaspoLoader"
import PaginationControls from "@/components/PaginationControls"
import { buildPaginationMeta, type PaginationMeta } from "@/lib/pagination"
import type { WalletTransactionRecord } from "@/lib/sheets"

interface WalletSummary {
  customerId: string
  availableBalance: number
  totalCredits: number
  totalDebits: number
  totalTransactions?: number
  transactions: WalletTransactionRecord[]
  pagination?: PaginationMeta
}

function formatWalletDate(iso?: string): string {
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

export default function WalletClient() {
  const { status } = useSession()
  const router = useRouter()
  const [summary, setSummary] = useState<WalletSummary | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push(`/login?callbackUrl=${encodeURIComponent("/wallet")}&message=${encodeURIComponent("Please log in to view your CLASPO Wallet.")}`)
      return
    }
    if (status !== "authenticated") return

    let active = true
    setLoading(true)
    fetch(`/api/wallet?page=${page}&limit=10`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || "Unable to load CLASPO Wallet.")
        return data
      })
      .then((data) => {
        if (!active) return
        setSummary(data)
        setError("")
      })
      .catch((err: any) => {
        if (!active) return
        setError(err?.message || "Unable to load CLASPO Wallet.")
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [status, router, page])

  if (status === "loading" || loading) {
    return <ClaspoLoader fullScreen message="Loading your CLASPO Wallet…" />
  }

  if (status === "unauthenticated") {
    return null
  }

  const available = summary?.availableBalance ?? 0
  const credits = summary?.totalCredits ?? 0
  const debits = summary?.totalDebits ?? 0
  const transactions = summary?.transactions ?? []

  return (
    <div style={{ minHeight: "100vh", paddingTop: 120, paddingBottom: 80, background: "#FAFAFA" }}>
      <div className="W" style={{ maxWidth: 880 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 28 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#F36B12", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
              CLASPO WALLET
            </div>
            <h1 style={{ fontSize: 28, fontWeight: 900, color: "#111827", margin: 0 }}>
              Wallet &amp; Store Credits
            </h1>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <Link href="/track-order" className="btn" style={{ background: "#FFFFFF", border: "1px solid #E5E7EB", color: "#111827" }}>
              My Orders
            </Link>
            <Link href="/products" className="btn bp">
              Shop Now
            </Link>
          </div>
        </div>

        {error && (
          <div style={{ padding: "14px 18px", background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 12, color: "#991B1B", fontSize: 14, marginBottom: 24 }}>
            {error}
          </div>
        )}

        {/* Summary Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 32 }}>
          <div style={{ background: "linear-gradient(135deg, #F36B12 0%, #D9570A 100%)", color: "#FFFFFF", borderRadius: 16, padding: 24 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", opacity: 0.9 }}>
              Available Balance
            </div>
            <div style={{ fontSize: 32, fontWeight: 900, marginTop: 8 }}>
              {formatPrice(available)}
            </div>
            <div style={{ fontSize: 12.5, opacity: 0.9, marginTop: 6 }}>
              Usable at checkout on your next order
            </div>
          </div>

          <div style={{ background: "#FFFFFF", border: "1px solid #E5E7EB", borderRadius: 16, padding: 24 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#6B7280" }}>
              Total Credits
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, color: "#059669", marginTop: 8 }}>
              +{formatPrice(credits)}
            </div>
            <div style={{ fontSize: 12.5, color: "#6B7280", marginTop: 6 }}>
              From approved product returns
            </div>
          </div>

          <div style={{ background: "#FFFFFF", border: "1px solid #E5E7EB", borderRadius: 16, padding: 24 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#6B7280" }}>
              Total Debits
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, color: "#111827", marginTop: 8 }}>
              -{formatPrice(debits)}
            </div>
            <div style={{ fontSize: 12.5, color: "#6B7280", marginTop: 6 }}>
              Applied toward orders
            </div>
          </div>
        </div>

        {/* Transaction History */}
        <div style={{ background: "#FFFFFF", border: "1px solid #E5E7EB", borderRadius: 16, overflow: "hidden" }}>
          <div style={{ padding: "18px 24px", borderBottom: "1px solid #E5E7EB", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 17, fontWeight: 800, color: "#111827", margin: 0 }}>
              Transaction History
            </h2>
            <span style={{ fontSize: 12.5, color: "#6B7280", fontWeight: 600 }}>
              {transactions.length} transaction{transactions.length !== 1 ? "s" : ""}
            </span>
          </div>

          {transactions.length === 0 ? (
            <div style={{ padding: "48px 24px", textAlign: "center", color: "#6B7280", fontSize: 14 }}>
              No wallet transactions yet. Return credits and checkout wallet payments will appear here.
            </div>
          ) : (
            <div style={{ display: "grid" }}>
              {transactions.map((tx) => {
                const isCredit = tx.transactionType === "Credit"
                return (
                  <div
                    key={tx.transactionId}
                    style={{
                      padding: "16px 24px",
                      borderBottom: "1px solid #F3F4F6",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 16,
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 800,
                            padding: "2px 8px",
                            borderRadius: 999,
                            background: isCredit ? "#ECFDF5" : "#FEF2F2",
                            color: isCredit ? "#059669" : "#DC2626",
                          }}
                        >
                          {tx.transactionType}
                        </span>
                        <span style={{ fontSize: 14, fontWeight: 700, color: "#111827" }}>
                          {tx.description}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#6B7280", marginTop: 6, display: "flex", gap: 12, flexWrap: "wrap" }}>
                        <span>Tx: {tx.transactionId}</span>
                        {tx.referenceId && <span>Ref: {tx.referenceId}</span>}
                        {tx.orderId && <span>Order: {tx.orderId}</span>}
                        <span>{formatWalletDate(tx.createdAt)}</span>
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: 17,
                        fontWeight: 800,
                        color: isCredit ? "#059669" : "#111827",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {isCredit ? "+" : "-"}{formatPrice(tx.amount)}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <PaginationControls
            pagination={
              summary?.pagination ?? buildPaginationMeta(summary?.totalTransactions ?? transactions.length, page, 10)
            }
            loading={loading}
            itemLabel="transactions"
            onPageChange={setPage}
          />
        </div>
      </div>
    </div>
  )
}

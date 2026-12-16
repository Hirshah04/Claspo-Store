"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import Link from "next/link"
import type { ManagerReviewEntry, ManagerReviewsPayload } from "@/lib/sheets"
import type { PaginationMeta } from "@/lib/pagination"
import PaginationControls from "@/components/PaginationControls"

function formatReviewDateTime(iso?: string): string {
  if (!iso) return "Date not recorded"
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

export default function ReviewsClient({
  initialPayload,
  initialPagination,
}: {
  initialPayload: ManagerReviewsPayload
  initialPagination: PaginationMeta
}) {
  const [payload, setPayload] = useState<ManagerReviewsPayload>(initialPayload)
  const [pagination, setPagination] = useState<PaginationMeta>(initialPagination)
  const [selectedProductId, setSelectedProductId] = useState<string>("")
  const [ratingFilter, setRatingFilter] = useState<string>("all")
  const [verifiedFilter, setVerifiedFilter] = useState<"all" | "verified" | "curated">("all")
  const [searchQuery, setSearchQuery] = useState<string>("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [confirmDelete, setConfirmDelete] = useState<ManagerReviewEntry | null>(null)
  const [deleting, setDeleting] = useState(false)
  const isFirstRender = useRef(true)

  const refreshReviews = useCallback(
    async (
      targetPage = 1,
      productIdOverride?: string,
      ratingOverride?: string,
      verifiedOverride?: "all" | "verified" | "curated",
      searchOverride?: string
    ) => {
      const pid = productIdOverride !== undefined ? productIdOverride : selectedProductId
      const rating = ratingOverride !== undefined ? ratingOverride : ratingFilter
      const verified = verifiedOverride !== undefined ? verifiedOverride : verifiedFilter
      const search = searchOverride !== undefined ? searchOverride : searchQuery

      setLoading(true)
      setError("")
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: "10",
        })
        if (pid) params.set("productId", pid)
        if (rating !== "all") params.set("rating", rating)
        if (verified !== "all") params.set("verified", verified)
        if (search.trim()) params.set("search", search.trim())

        const res = await fetch(`/api/product-manager/reviews?${params.toString()}`, {
          cache: "no-store",
        })
        const data = await res.json()
        if (!res.ok) {
          throw new Error(data.error || "Failed to load product reviews.")
        }
        setPayload({
          reviews: data.reviews ?? [],
          productOptions: data.productOptions ?? [],
          stats: data.stats ?? {
            totalReviews: 0,
            verifiedReviews: 0,
            averageRating: 0,
            reviewedProductsCount: 0,
          },
        })
        if (data.pagination) {
          setPagination(data.pagination)
        }
      } catch (err: any) {
        setError(err?.message || "Failed to refresh reviews from Google Sheets.")
      } finally {
        setLoading(false)
      }
    },
    [selectedProductId, ratingFilter, verifiedFilter, searchQuery]
  )

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    const timer = setTimeout(() => {
      void refreshReviews(1, selectedProductId, ratingFilter, verifiedFilter, searchQuery)
    }, 250)
    return () => clearTimeout(timer)
  }, [selectedProductId, ratingFilter, verifiedFilter, searchQuery, refreshReviews])

  const handleProductChange = (nextProductId: string) => {
    setSelectedProductId(nextProductId)
  }

  const handleDeleteReview = async () => {
    if (!confirmDelete) return
    setDeleting(true)
    setError("")
    try {
      const res = await fetch(
        `/api/product-manager/reviews?productId=${encodeURIComponent(confirmDelete.productId)}&reviewId=${encodeURIComponent(confirmDelete.id)}`,
        { method: "DELETE" }
      )
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete review.")
      }
      setConfirmDelete(null)
      setToast("Review removed from Google Sheets.")
      setTimeout(() => setToast(""), 3500)
      await refreshReviews(pagination.page, selectedProductId, ratingFilter, verifiedFilter, searchQuery)
    } catch (err: any) {
      setError(err?.message || "Unable to delete review.")
    } finally {
      setDeleting(false)
    }
  }

  const visibleReviews = payload.reviews

  return (
    <div>
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: 24,
            right: 24,
            zIndex: 9999,
            background: "#17191C",
            color: "#FFFFFF",
            padding: "12px 20px",
            borderRadius: 10,
            fontSize: 13.5,
            fontWeight: 700,
            boxShadow: "0 10px 30px rgba(0,0,0,0.2)",
          }}
        >
          ✓ {toast}
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 14,
          marginBottom: 24,
        }}
      >
        <div>
          <h1 className="pm-page-title">Customer Product Reviews</h1>
          <p style={{ fontSize: 14, color: "#6B7280", margin: "4px 0 0" }}>
            Live customer and store reviews synced directly from the Google Sheets Products database.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshReviews()}
          disabled={loading}
          className="pm-btn pm-btn-secondary"
        >
          {loading ? "Refreshing…" : "↻ Sync Latest from Sheets"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            marginBottom: 20,
            padding: "12px 16px",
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

      {/* Summary KPI Cards */}
      <div className="pm-stats-grid" style={{ marginBottom: 24 }}>
        <div className="pm-stat-card">
          <div className="pm-stat-header">
            <span className="pm-stat-label">
              {selectedProductId ? "Product Reviews" : "Total Reviews"}
            </span>
          </div>
          <div className="pm-stat-value">{payload.stats.totalReviews}</div>
        </div>

        <div className="pm-stat-card">
          <div className="pm-stat-header">
            <span className="pm-stat-label">Average Rating</span>
          </div>
          <div className="pm-stat-value" style={{ color: "#F36B12" }}>
            {payload.stats.totalReviews > 0 ? `${payload.stats.averageRating.toFixed(1)} ★` : "—"}
          </div>
        </div>

        <div className="pm-stat-card">
          <div className="pm-stat-header">
            <span className="pm-stat-label">Verified Purchases</span>
          </div>
          <div className="pm-stat-value" style={{ color: "#059669" }}>
            {payload.stats.verifiedReviews}
          </div>
        </div>

        <div className="pm-stat-card">
          <div className="pm-stat-header">
            <span className="pm-stat-label">Reviewed Products</span>
          </div>
          <div className="pm-stat-value">{payload.stats.reviewedProductsCount}</div>
        </div>
      </div>

      {/* Product-wise & Attribute Filters */}
      <div
        className="pm-card"
        style={{
          padding: "16px 20px",
          marginBottom: 22,
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: 14,
          alignItems: "end",
        }}
      >
        <div>
          <label htmlFor="pm-review-product-filter" className="pm-label">
            Filter by Product (ID)
          </label>
          <select
            id="pm-review-product-filter"
            className="pm-select"
            value={selectedProductId}
            onChange={(e) => void handleProductChange(e.target.value)}
            disabled={loading}
          >
            <option value="">All Products ({payload.productOptions.reduce((sum, p) => sum + p.reviewCount, 0)})</option>
            {payload.productOptions.map((opt) => (
              <option key={opt.productId} value={opt.productId}>
                {opt.productName} ({opt.productId}) — {opt.reviewCount}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="pm-review-rating-filter" className="pm-label">
            Rating
          </label>
          <select
            id="pm-review-rating-filter"
            className="pm-select"
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value)}
          >
            <option value="all">All Ratings</option>
            <option value="5">5 Stars</option>
            <option value="4">4 Stars</option>
            <option value="3">3 Stars</option>
            <option value="2">2 Stars</option>
            <option value="1">1 Star</option>
          </select>
        </div>

        <div>
          <label htmlFor="pm-review-status-filter" className="pm-label">
            Review Status
          </label>
          <select
            id="pm-review-status-filter"
            className="pm-select"
            value={verifiedFilter}
            onChange={(e) => setVerifiedFilter(e.target.value as "all" | "verified" | "curated")}
          >
            <option value="all">All Statuses</option>
            <option value="verified">Verified Purchase</option>
            <option value="curated">Curated Entry</option>
          </select>
        </div>

        <div>
          <label htmlFor="pm-review-search" className="pm-label">
            Search Reviews
          </label>
          <input
            id="pm-review-search"
            type="text"
            className="pm-input"
            placeholder="Customer, email, order ID, keyword..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Reviews List */}
      {loading && payload.reviews.length === 0 ? (
        <div className="pm-card" style={{ padding: 40, textAlign: "center", color: "#6B7280" }}>
          Loading reviews from Google Sheets…
        </div>
      ) : visibleReviews.length === 0 ? (
        <div className="pm-card" style={{ padding: "48px 24px", textAlign: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: "#17191C", marginBottom: 6 }}>
            {payload.reviews.length === 0
              ? selectedProductId
                ? "No reviews submitted for this product yet"
                : "No customer reviews in Google Sheets yet"
              : "No reviews match your current filters"}
          </div>
          <p style={{ fontSize: 13.5, color: "#6B7280", margin: "0 0 16px" }}>
            When customers submit verified product reviews on the storefront, they will appear here automatically.
          </p>
          {(selectedProductId || ratingFilter !== "all" || verifiedFilter !== "all" || searchQuery) && (
            <button
              type="button"
              className="pm-btn pm-btn-secondary"
              onClick={() => {
                setRatingFilter("all")
                setVerifiedFilter("all")
                setSearchQuery("")
                if (selectedProductId) void handleProductChange("")
              }}
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          {visibleReviews.map((rev) => (
            <article
              key={`${rev.productId}::${rev.id}`}
              className="pm-card"
              style={{ padding: "20px 24px" }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  flexWrap: "wrap",
                  gap: 14,
                  marginBottom: 12,
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                    <Link
                      href={`/secure-product-manager/products/edit/${rev.productId}`}
                      style={{
                        fontSize: 13,
                        fontWeight: 800,
                        color: "#D9570A",
                        background: "#FFF4ED",
                        border: "1px solid #FED7AA",
                        padding: "3px 10px",
                        borderRadius: 6,
                        textDecoration: "none",
                      }}
                    >
                      {rev.productName}
                    </Link>
                    <span style={{ fontSize: 12, fontFamily: "monospace", color: "#6B7280" }}>
                      ID: {rev.productId}
                    </span>
                    {rev.productSku && (
                      <span style={{ fontSize: 12, fontFamily: "monospace", color: "#6B7280" }}>
                        • SKU: {rev.productSku}
                      </span>
                    )}
                    {rev.verified ? (
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: "#047857",
                          background: "#ECFDF5",
                          border: "1px solid #A7F3D0",
                          padding: "2px 9px",
                          borderRadius: 999,
                        }}
                      >
                        ✓ Verified Purchase
                      </span>
                    ) : (
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: "#4B5563",
                          background: "#F3F4F6",
                          border: "1px solid #E5E7EB",
                          padding: "2px 9px",
                          borderRadius: 999,
                        }}
                      >
                        Curated Entry
                      </span>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ color: "#F36B12", fontSize: 16, letterSpacing: 1 }}>
                      {"★".repeat(rev.rating)}
                      <span style={{ color: "#D1D5DB" }}>{"★".repeat(5 - rev.rating)}</span>
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#17191C" }}>
                      {rev.rating}.0 / 5
                    </span>
                    <span style={{ fontSize: 12.5, color: "#6B7280" }}>
                      {formatReviewDateTime(rev.createdAt)}
                    </span>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                  <Link
                    href={`/secure-product-manager/products/edit/${rev.productId}`}
                    className="pm-btn pm-btn-secondary"
                    style={{ fontSize: 12.5, padding: "6px 12px" }}
                  >
                    Manage Product
                  </Link>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(rev)}
                    className="pm-btn pm-btn-danger"
                    style={{ fontSize: 12.5, padding: "6px 12px" }}
                  >
                    Delete
                  </button>
                </div>
              </div>

              {rev.title && (
                <h2 style={{ fontSize: 16, fontWeight: 800, color: "#17191C", margin: "0 0 6px" }}>
                  {rev.title}
                </h2>
              )}

              <p style={{ fontSize: 14, color: "#374151", lineHeight: 1.6, margin: "0 0 14px", whiteSpace: "pre-line" }}>
                {rev.description}
              </p>

              <div
                style={{
                  borderTop: "1px solid #F3F4F6",
                  paddingTop: 10,
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 16,
                  fontSize: 12.5,
                  color: "#6B7280",
                }}
              >
                <span>
                  Customer: <strong style={{ color: "#17191C" }}>{rev.reviewerName}</strong>
                </span>
                {rev.reviewerEmail && (
                  <span>
                    Email: <strong style={{ color: "#374151" }}>{rev.reviewerEmail}</strong>
                  </span>
                )}
                {rev.orderId && (
                  <span style={{ fontFamily: "monospace" }}>
                    Order ID: <strong style={{ color: "#374151" }}>{rev.orderId}</strong>
                  </span>
                )}
                {rev.customerId && (
                  <span style={{ fontFamily: "monospace" }}>
                    Customer ID: {rev.customerId}
                  </span>
                )}
              </div>
            </article>
          ))}

          <div className="pm-card" style={{ overflow: "hidden" }}>
            <PaginationControls
              pagination={pagination}
              loading={loading}
              itemLabel="reviews"
              onPageChange={(nextPage) =>
                refreshReviews(nextPage, selectedProductId, ratingFilter, verifiedFilter, searchQuery)
              }
            />
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm review deletion"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            className="pm-card"
            style={{ maxWidth: 440, width: "100%", padding: 28, background: "#FFFFFF" }}
          >
            <h3 style={{ fontSize: 18, fontWeight: 800, color: "#17191C", margin: "0 0 8px" }}>
              Delete Review?
            </h3>
            <p style={{ fontSize: 14, color: "#4B5563", lineHeight: 1.55, margin: "0 0 20px" }}>
              Remove <strong>{confirmDelete.reviewerName}</strong>&apos;s {confirmDelete.rating}★ review from{" "}
              <strong>{confirmDelete.productName}</strong> in Google Sheets?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="pm-btn pm-btn-secondary"
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="pm-btn pm-btn-danger"
                onClick={() => void handleDeleteReview()}
                disabled={deleting}
              >
                {deleting ? "Deleting…" : "Delete Review"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

"use client"

import type { PaginationMeta } from "@/lib/pagination"

interface PaginationControlsProps {
  pagination: PaginationMeta
  onPageChange: (page: number) => void
  loading?: boolean
  itemLabel?: string
}

function getVisiblePages(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }

  const pages: Array<number | "ellipsis"> = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)

  if (start > 2) pages.push("ellipsis")
  for (let p = start; p <= end; p++) {
    pages.push(p)
  }
  if (end < total - 1) pages.push("ellipsis")
  pages.push(total)

  return pages
}

export default function PaginationControls({
  pagination,
  onPageChange,
  loading = false,
  itemLabel = "records",
}: PaginationControlsProps) {
  const { page, total, totalPages, startIndex, endIndex } = pagination

  if (total === 0) return null

  const pages = getVisiblePages(page, totalPages)
  const isFirst = page <= 1 || loading
  const isLast = page >= totalPages || loading

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "14px 18px",
        borderTop: "1px solid #E5E7EB",
        background: "#FAFAFA",
      }}
    >
      <div style={{ fontSize: 13, color: "#4B5563", fontWeight: 500 }}>
        Showing <strong style={{ color: "#17191C" }}>{startIndex}–{endIndex}</strong> of{" "}
        <strong style={{ color: "#17191C" }}>{total}</strong> {itemLabel}
      </div>

      <nav
        aria-label="Pagination"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          maxWidth: "100%",
        }}
      >
        <button
          type="button"
          disabled={isFirst}
          onClick={() => onPageChange(page - 1)}
          style={{
            padding: "7px 12px",
            minHeight: 36,
            borderRadius: 8,
            border: "1px solid #D1D5DB",
            background: isFirst ? "#F3F4F6" : "#FFFFFF",
            color: isFirst ? "#9CA3AF" : "#17191C",
            fontSize: 13,
            fontWeight: 600,
            cursor: isFirst ? "not-allowed" : "pointer",
          }}
        >
          Previous
        </button>

        {pages.map((entry, idx) =>
          entry === "ellipsis" ? (
            <span
              key={`ellipsis-${idx}`}
              style={{
                padding: "0 6px",
                fontSize: 13,
                color: "#6B7280",
                userSelect: "none",
              }}
            >
              …
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              disabled={loading}
              aria-current={entry === page ? "page" : undefined}
              onClick={() => {
                if (entry !== page) onPageChange(entry)
              }}
              style={{
                minWidth: 36,
                minHeight: 36,
                padding: "7px 10px",
                borderRadius: 8,
                border: entry === page ? "1px solid #F36B12" : "1px solid #D1D5DB",
                background: entry === page ? "#F36B12" : "#FFFFFF",
                color: entry === page ? "#FFFFFF" : "#17191C",
                fontSize: 13,
                fontWeight: entry === page ? 800 : 600,
                cursor: loading ? "wait" : "pointer",
              }}
            >
              {entry}
            </button>
          )
        )}

        <button
          type="button"
          disabled={isLast}
          onClick={() => onPageChange(page + 1)}
          style={{
            padding: "7px 12px",
            minHeight: 36,
            borderRadius: 8,
            border: "1px solid #D1D5DB",
            background: isLast ? "#F3F4F6" : "#FFFFFF",
            color: isLast ? "#9CA3AF" : "#17191C",
            fontSize: 13,
            fontWeight: 600,
            cursor: isLast ? "not-allowed" : "pointer",
          }}
        >
          Next
        </button>
      </nav>
    </div>
  )
}

"use client"

import { useState, useMemo, useEffect } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import type { Product } from "@/lib/sheets"
import ProductCard from "./ProductCard"

interface ProductCatalogProps {
  initialProducts: Product[]
  initialQuery?: string
}

export default function ProductCatalog({
  initialProducts,
  initialQuery = "",
}: ProductCatalogProps) {
  const searchParams = useSearchParams()
  const router = useRouter()

  const urlQuery = searchParams.get("q") || initialQuery || ""

  const [searchQuery, setSearchQuery] = useState<string>(urlQuery)
  const [sortBy, setSortBy] = useState<string>("default")

  // Sync state if URL search query changes
  useEffect(() => {
    if (searchParams.get("q") !== null) {
      setSearchQuery(searchParams.get("q") || "")
    }
  }, [searchParams])

  // Filter & sort products
  const filteredProducts = useMemo(() => {
    return initialProducts
      .filter((p) => {
        // Search query filter
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim()
          const nameMatch = p.name ? p.name.toLowerCase().includes(q) : false
          const descMatch = p.description ? p.description.toLowerCase().includes(q) : false
          const shortDescMatch = p.shortDescription ? p.shortDescription.toLowerCase().includes(q) : false
          const skuMatch = p.sku ? p.sku.toLowerCase().includes(q) : false

          if (!nameMatch && !descMatch && !shortDescMatch && !skuMatch) {
            return false
          }
        }

        return true
      })
      .sort((a, b) => {
        const priceA = a.discountPrice ? Number(a.discountPrice) : Number(a.price) || 0
        const priceB = b.discountPrice ? Number(b.discountPrice) : Number(b.price) || 0

        if (sortBy === "price-low") return priceA - priceB
        if (sortBy === "price-high") return priceB - priceA
        if (sortBy === "name-asc") return (a.name || "").localeCompare(b.name || "")
        if (sortBy === "name-desc") return (b.name || "").localeCompare(a.name || "")
        return 0
      })
  }, [initialProducts, searchQuery, sortBy])

  const handleResetFilters = () => {
    setSearchQuery("")
    setSortBy("default")
    router.replace("/products", { scroll: false })
  }

  return (
    <div style={{ width: "100%", maxWidth: 1360, margin: "0 auto", padding: "0 20px" }}>
      {/* ── Search & Filter Controls ── */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          marginBottom: 22,
          padding: "14px 20px",
          background: "#FFFFFF",
          borderRadius: 12,
          border: "1px solid #E5E7EB",
          boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
        }}
      >
        {/* Search input */}
        <div style={{ position: "relative", flex: "1 1 280px", maxWidth: 420 }}>
          <input
            type="text"
            placeholder="Search by product name, SKU, or keyword..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 14px 10px 38px",
              borderRadius: 8,
              border: "1px solid #E5E7EB",
              background: "#F9FAFB",
              fontSize: 14,
              color: "#17191C",
              outline: "none",
              transition: "border-color 0.2s, box-shadow 0.2s",
            }}
            onFocus={(e) => {
              e.target.style.borderColor = "#F36B12"
              e.target.style.boxShadow = "0 0 0 3px rgba(243, 107, 18, 0.12)"
              e.target.style.background = "#FFFFFF"
            }}
            onBlur={(e) => {
              e.target.style.borderColor = "#E5E7EB"
              e.target.style.boxShadow = "none"
              e.target.style.background = "#F9FAFB"
            }}
          />
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#9CA3AF"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ position: "absolute", left: 13, top: 13, pointerEvents: "none" }}
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              type="button"
              style={{
                position: "absolute",
                right: 12,
                top: 10,
                background: "transparent",
                border: "none",
                color: "#9CA3AF",
                cursor: "pointer",
                fontSize: 16,
              }}
            >
              ✕
            </button>
          )}
        </div>

        {/* Results summary & Sort dropdown */}
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13.5, color: "#6B7280", fontWeight: 500 }}>
            Showing <strong style={{ color: "#17191C" }}>{filteredProducts.length}</strong> {filteredProducts.length === 1 ? "product" : "products"}
          </span>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label htmlFor="sort-select" style={{ fontSize: 13.5, color: "#4B5563", fontWeight: 600 }}>
              Sort:
            </label>
            <select
              id="sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              style={{
                padding: "8px 12px",
                borderRadius: 8,
                border: "1px solid #E5E7EB",
                background: "#FFFFFF",
                fontSize: 13.5,
                color: "#17191C",
                fontWeight: 500,
                cursor: "pointer",
                outline: "none",
              }}
            >
              <option value="default">Featured</option>
              <option value="price-low">Price: Low to High</option>
              <option value="price-high">Price: High to Low</option>
              <option value="name-asc">Name: A to Z</option>
              <option value="name-desc">Name: Z to A</option>
            </select>
          </div>
        </div>
      </div>

      {/* ── Products Grid ── */}
      {filteredProducts.length > 0 ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))",
            gap: 28,
            marginBottom: 60,
          }}
        >
          {filteredProducts.map((product, idx) => (
            <ProductCard key={product.id || product.handle || idx} product={product} index={idx} />
          ))}
        </div>
      ) : (
        /* Empty State */
        <div
          style={{
            background: "#FFFFFF",
            borderRadius: 16,
            border: "1px solid #E5E7EB",
            padding: "64px 24px",
            textAlign: "center",
            maxWidth: 600,
            margin: "0 auto 60px",
            boxShadow: "0 2px 8px rgba(0, 0, 0, 0.04)",
          }}
        >
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: "50%",
              background: "#FFF4ED",
              color: "#F36B12",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 20px",
            }}
          >
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </div>

          <h3 style={{ fontSize: 20, fontWeight: 800, color: "#17191C", marginBottom: 8 }}>
            {initialProducts.length === 0
              ? "New Products Arriving Soon"
              : "No Products Found"}
          </h3>

          <p style={{ fontSize: 14.5, color: "#6B7280", lineHeight: 1.6, marginBottom: 24 }}>
            {initialProducts.length === 0
              ? "Our product catalog is currently being updated through the Product Management Portal. New smart home arrivals will appear automatically here once uploaded."
              : `We couldn't find any products matching your search ${searchQuery ? `for "${searchQuery}"` : ""}. Try resetting your search.`}
          </p>

          <button
            onClick={handleResetFilters}
            type="button"
            style={{
              background: "#F36B12",
              color: "#FFFFFF",
              border: "none",
              padding: "12px 28px",
              borderRadius: 9999,
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
              boxShadow: "0 4px 12px rgba(243, 107, 18, 0.3)",
              transition: "background 0.2s",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "#D9570A")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "#F36B12")}
          >
            View All Products
          </button>
        </div>
      )}
    </div>
  )
}

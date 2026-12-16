import type { Metadata } from "next"
import { getProducts } from "@/lib/sheets"
import ProductCatalog from "@/components/ProductCatalog"

export const metadata: Metadata = {
  title: "Products | CLASPO — Smart Home Solutions",
  description: "Shop CLASPO Vacuum Bags, Adhesive Hooks, Microfiber Towels, Fleece Towels, Water Shower Filters, and Car Care Kits online in India.",
}

// Revalidate every 60s via ISR (and immediately via revalidatePath on mutations)
export const revalidate = 60

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const resolved = await searchParams
  const queryParam = resolved?.q || ""

  // Fetch all active products directly from Google Sheets
  const products = await getProducts().catch(() => [])

  return (
    <div style={{ background: "var(--bg, #F9FAFB)", minHeight: "100vh" }}>
      {/* ── Inner Banner ── */}
      <div style={{ paddingTop: 76 }}>
        <section className="inner-banner" style={{ padding: "36px 0" }}>
          <div className="W">
            <div className="inner-banner__eyebrow">Products</div>
            <h1 className="D2 inner-banner__h">Smart Home &amp; Everyday Essentials</h1>
            <p className="inner-banner__p">
              Explore our Vacuum Bags, Adhesive Hooks, Microfiber &amp; Fleece Towels, Water Shower Filters, and Car Care Kits &mdash; orders above ₹899 qualify for free shipping.
            </p>
          </div>
        </section>
      </div>

      {/* ── Dynamic Products Catalog ── */}
      <section style={{ padding: "28px 0 64px" }}>
        <ProductCatalog
          initialProducts={products}
          initialQuery={queryParam}
        />
      </section>

      {/* ── Bottom Brand CTA ── */}
      <section style={{ padding: "52px 0", background: "#303638", color: "#FFFFFF" }}>
        <div className="W" style={{ textAlign: "center", maxWidth: 680, margin: "0 auto" }}>
          <h2 style={{ fontSize: 32, fontWeight: 900, marginBottom: 14, color: "#FFFFFF", letterSpacing: "-0.02em" }}>
            Making Everyday Living Effortless
          </h2>
          <p style={{ fontSize: 16, color: "rgba(255,255,255,0.85)", lineHeight: 1.65, marginBottom: 28 }}>
            Discover practical, stylish, and durable solutions designed to make your daily routine smarter and simpler.
          </p>
          <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <a
              href="/contact"
              style={{
                background: "#F36B12",
                color: "#FFFFFF",
                fontSize: 14,
                fontWeight: 700,
                padding: "14px 32px",
                borderRadius: 9999,
                textDecoration: "none",
                boxShadow: "0 4px 14px rgba(243, 107, 18, 0.35)",
              }}
            >
              Contact Support &rarr;
            </a>
          </div>
        </div>
      </section>
    </div>
  )
}

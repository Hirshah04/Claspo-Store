"use client"

import Link from "next/link"
import Image from "next/image"
import type { Blog } from "@/lib/sheets"

interface LatestBlogsProps {
  blogs?: Blog[]
}

const FALLBACK_BLOGS = [
  {
    title: "How to Free Up Closet Space with Airtight Vacuum Storage Bags",
    slug: "how-to-free-up-closet-space-with-vacuum-storage-bags",
    publishDate: "2026-11-30",
    metaDescription: "Practical steps to store bulky blankets, seasonal clothes, and daily accessories neatly with CLASPO Vacuum Bags and Adhesive Hooks.",
    imageUrl: "https://res.cloudinary.com/zix98rqa/image/upload/v1796105988/claspo/products/blog/images/blog_vacuum_bag_storage.jpg",
    keywords: "Vacuum Bag, Home Storage, Adhesive Hooks",
  },
  {
    title: "Hard Water in the Bathroom? Upgrade Your Shower & Towel Routine",
    slug: "hard-water-bathroom-shower-filter-and-towel-care",
    publishDate: "2026-12-01",
    metaDescription: "Learn how an inline Water Shower Filter and plush quick-dry Fleece Towels improve everyday bathroom comfort across Indian homes.",
    imageUrl: "https://res.cloudinary.com/zix98rqa/image/upload/v1796105989/claspo/products/blog/images/blog_shower_water_filter.jpg",
    keywords: "Water Shower Filter, Fleece Towel, Bathroom Care",
  },
  {
    title: "The Simple Weekend Car Care Routine Using Microfiber Towels",
    slug: "weekend-car-care-routine-with-microfiber-towels",
    publishDate: "2026-12-01",
    metaDescription: "Keep paintwork, glass, and cabin interiors spotless at home with soft Microfiber Towels and the CLASPO Car Care Kit.",
    imageUrl: "https://res.cloudinary.com/zix98rqa/image/upload/v1796105990/claspo/products/blog/images/blog_car_care_microfiber.jpg",
    keywords: "Car Care Kit, Microfiber Towel, Vehicle Maintenance",
  },
]

function isValidImageUrl(url?: string | null): boolean {
  if (!url || url === "-") return false
  if (url.startsWith("/")) return true
  try {
    new URL(url)
    return true
  } catch {
    return false
  }
}

function formatPublishDate(dateStr?: string): string {
  if (!dateStr) return ""
  const parsed = new Date(dateStr)
  if (Number.isNaN(parsed.getTime())) return dateStr
  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export default function LatestBlogs({ blogs = [] }: LatestBlogsProps) {
  // Show only published blogs from Google Sheets, fallback to home living articles if empty
  const publishedBlogs = blogs.filter((b) => b.published !== false)
  const displayBlogs = publishedBlogs.length > 0 ? publishedBlogs.slice(0, 4) : FALLBACK_BLOGS

  return (
    <section className="sec" style={{ background: "#FFFFFF", padding: "64px 0", borderBottom: "1px solid #E5E5E5" }}>
      <style>{`
        .home-blog-card { transition: transform 0.2s ease, box-shadow 0.2s ease; }
        .home-blog-card:hover { transform: translateY(-4px); box-shadow: 0 12px 40px rgba(0,0,0,0.14); }
      `}</style>
      <div className="W">
        {/* Header */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 20, marginBottom: 36 }}>
          <div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                background: "#FFF0E5",
                color: "#D9570A",
                fontSize: 12,
                fontWeight: 800,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                padding: "6px 14px",
                borderRadius: "4px",
                border: "1px solid rgba(243, 107, 18, 0.25)",
                marginBottom: 14,
              }}
            >
              Latest Insights
            </div>
            <h2
              style={{
                fontSize: "clamp(26px, 3.5vw, 38px)",
                fontWeight: 800,
                color: "#17191C",
                letterSpacing: "-0.02em",
                lineHeight: 1.2,
                margin: 0,
              }}
            >
              Home Ideas &amp; Everyday Guides
            </h2>
          </div>

          <Link
            href="/blog"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              color: "#F36B12",
              fontWeight: 700,
              fontSize: 14,
              textDecoration: "none",
              transition: "transform 0.15s ease, color 0.15s ease",
            }}
            onMouseEnter={e => {
              e.currentTarget.style.color = "#D9570A"
              e.currentTarget.style.transform = "translateX(3px)"
            }}
            onMouseLeave={e => {
              e.currentTarget.style.color = "#F36B12"
              e.currentTarget.style.transform = "translateX(0)"
            }}
          >
            Browse All Articles
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12,5 19,12 12,19" />
            </svg>
          </Link>
        </div>

        {/* Compact Responsive Blog Grid (matches /blog card design at compact homepage scale) */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))",
            gap: 20,
          }}
        >
          {displayBlogs.map((b, i) => (
            <Link
              key={b.slug || i}
              href={`/blog/${b.slug}`}
              prefetch={false}
              style={{ textDecoration: "none", display: "block" }}
            >
              <article
                className="home-blog-card"
                style={{
                  background: "var(--cBg)",
                  border: "1px solid var(--bd)",
                  borderRadius: "var(--rL)",
                  overflow: "hidden",
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                {/* Cover image */}
                <div style={{ aspectRatio: "16/9", background: "var(--bg2)", position: "relative", overflow: "hidden" }}>
                  {isValidImageUrl(b.imageUrl) ? (
                    <Image
                      src={b.imageUrl!}
                      alt={b.title}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 280px"
                      style={{ objectFit: "cover" }}
                    />
                  ) : (
                    <div
                      style={{
                        height: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        background: "var(--bg3)",
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="var(--text2)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="32" height="32">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="16" y1="13" x2="8" y2="13" />
                        <line x1="16" y1="17" x2="8" y2="17" />
                        <polyline points="10 9 9 9 8 9" />
                      </svg>
                    </div>
                  )}
                </div>

                {/* Body */}
                <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", flexGrow: 1 }}>
                  {b.keywords && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                      {b.keywords.split(",").slice(0, 3).map((kw) => (
                        <span
                          key={kw}
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 20,
                            background: "#FFF0E5",
                            color: "#D9570A",
                            border: "1px solid rgba(243, 107, 18, 0.25)",
                            textTransform: "uppercase",
                            letterSpacing: "0.05em",
                          }}
                        >
                          {kw.trim()}
                        </span>
                      ))}
                    </div>
                  )}

                  <h3
                    style={{
                      fontFamily: "var(--font-sora)",
                      fontSize: 16,
                      fontWeight: 800,
                      color: "var(--text)",
                      margin: "0 0 8px",
                      lineHeight: 1.35,
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {b.title}
                  </h3>

                  {b.metaDescription && (
                    <p
                      style={{
                        fontSize: 13.5,
                        color: "var(--text2)",
                        margin: "0 0 14px",
                        lineHeight: 1.55,
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {b.metaDescription}
                    </p>
                  )}

                  <div style={{ marginTop: "auto", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    {b.publishDate ? (
                      <span style={{ fontSize: 12, color: "var(--textM)" }}>
                        {formatPublishDate(b.publishDate)}
                      </span>
                    ) : <span />}
                    <span style={{ fontSize: 13, color: "var(--acc)", fontWeight: 700 }}>Read more &rarr;</span>
                  </div>
                </div>
              </article>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

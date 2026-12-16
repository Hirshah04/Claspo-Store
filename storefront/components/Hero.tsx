"use client"

import Link from "next/link"
import Image from "next/image"
import { useState, useEffect } from "react"
import { formatBannerValidityRange } from "@/lib/coupons"

export interface ActiveHeroCoupon {
  couponCode: string
  discountPercentage: number
  validFrom: string
  validTill: string
  bannerImageUrl: string
}

const HERO_SLIDES = [
  {
    title: "CLASPO Vacuum Storage Bags with Pump",
    subtitle: "Compress blankets, quilts & seasonal clothes cleanly",
    href: "/products/vacuum-bag",
    img: "https://res.cloudinary.com/zix98rqa/image/upload/v1796816195/claspo/products/prod_1795526951968/images/amz_vb_01.jpg",
    tag: "Creates 4x More Space",
  },
  {
    title: "Microfiber Cleaning Cloth (340 GSM)",
    subtitle: "Lint-free & scratch-free 40x40 cm towels for car, glass & home",
    href: "/products/microfiber-towel",
    img: "https://res.cloudinary.com/zix98rqa/image/upload/v1796816207/claspo/products/prod_1795602989601/images/amz_mt_01.jpg",
    tag: "340 GSM Pack of 4",
  },
  {
    title: "Wall Hooks for Hanging Strong",
    subtitle: "No-drill transparent nail hooks for frames, clocks & kitchen",
    href: "/products/wall-hooks-nail-hook-transparent",
    img: "https://res.cloudinary.com/zix98rqa/image/upload/v1796816231/claspo/products/prod_amz_hooks_transparent/images/amz_ht_01.jpg",
    tag: "Damage-Free Mount",
  },
]

export default function Hero({ activeCoupon = null }: { activeCoupon?: ActiveHeroCoupon | null }) {
  const [liveCoupon, setLiveCoupon] = useState<ActiveHeroCoupon | null>(activeCoupon)
  const [copiedCode, setCopiedCode] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [activeSlide, setActiveSlide] = useState(0)

  useEffect(() => {
    let mounted = true
    fetch("/api/coupons/active", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!mounted) return
        setLiveCoupon(data?.coupon || null)
        setNowMs(Date.now())
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    const clock = setInterval(() => setNowMs(Date.now()), 30000)
    return () => clearInterval(clock)
  }, [])

  const isCouponValidNow = Boolean(
    liveCoupon &&
      liveCoupon.bannerImageUrl &&
      nowMs >= new Date(liveCoupon.validFrom).getTime() &&
      nowMs <= new Date(liveCoupon.validTill).getTime()
  )

  const totalSlides = (isCouponValidNow ? 1 : 0) + HERO_SLIDES.length

  useEffect(() => {
    setActiveSlide((prev) => (prev >= totalSlides ? 0 : prev))
  }, [totalSlides])

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % totalSlides)
    }, 4500)
    return () => clearInterval(timer)
  }, [totalSlides])

  const showingCouponSlide = isCouponValidNow && activeSlide === 0
  const productSlideIndex = isCouponValidNow ? activeSlide - 1 : activeSlide
  const current = HERO_SLIDES[productSlideIndex] || HERO_SLIDES[0]

  const handleCopyCoupon = () => {
    if (!liveCoupon?.couponCode) return
    navigator.clipboard?.writeText(liveCoupon.couponCode).catch(() => {})
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  return (
    <section
      style={{
        background: "linear-gradient(180deg, #FFFFFF 0%, #FFF8F3 100%)",
        position: "relative",
        overflow: "hidden",
        padding: "clamp(142px, 12vw, 160px) 0 84px",
        borderBottom: "1px solid #E5E5E5",
      }}
    >
      {/* Decorative subtle ambient lights */}
      <div
        style={{
          position: "absolute",
          top: "-80px",
          right: "-80px",
          width: "550px",
          height: "550px",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(243, 107, 18, 0.08) 0%, rgba(255, 255, 255, 0) 70%)",
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          bottom: "-60px",
          left: "-60px",
          width: "400px",
          height: "400px",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(243, 107, 18, 0.04) 0%, rgba(255, 255, 255, 0) 70%)",
          pointerEvents: "none",
        }}
      />

      <div style={{ maxWidth: 1360, margin: "0 auto", padding: "0 24px", position: "relative", zIndex: 2 }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))",
            alignItems: "center",
            gap: "56px",
          }}
        >
          {/* ── Left Content ── */}
          <div>
            {/* Welcome Badge */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "6px",
                background: "#FFF0E5",
                border: "1px solid rgba(243, 107, 18, 0.25)",
                color: "#D9570A",
                fontSize: "12px",
                fontWeight: 800,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                marginBottom: "24px",
              }}
            >
              <span>✨</span>
              <span>WELCOME TO CLASPO</span>
            </div>

            {/* Main Heading */}
            <h1
              style={{
                fontSize: "clamp(34px, 5vw, 54px)",
                fontWeight: 900,
                letterSpacing: "-0.035em",
                lineHeight: 1.12,
                color: "#17191C",
                fontFamily: "var(--font-sora), sans-serif",
                marginBottom: "20px",
              }}
            >
              Smart Solutions for a<br />
              <span style={{ color: "#F36B12" }}>Better Everyday.</span>
            </h1>

            {/* Supporting Description */}
            <p
              style={{
                fontSize: "17px",
                lineHeight: 1.65,
                color: "#747474",
                maxWidth: "520px",
                marginBottom: "36px",
                fontFamily: "var(--font-dm-sans), sans-serif",
              }}
            >
              Discover airtight Vacuum Bags, drill-free Adhesive Hooks, plush Microfiber &amp; Fleece Towels, Water Shower Filters, and complete Car Care Kits built for everyday convenience.
            </p>

            {/* CTAs */}
            <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", marginBottom: "36px" }}>
              <Link
                href="/products"
                style={{
                  background: "#F36B12",
                  color: "#FFFFFF",
                  padding: "15px 34px",
                  borderRadius: "8px",
                  fontWeight: 700,
                  fontSize: "14.5px",
                  letterSpacing: "0.02em",
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "10px",
                  boxShadow: "0 4px 16px rgba(243, 107, 18, 0.3)",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.background = "#D9570A"
                  e.currentTarget.style.transform = "translateY(-1px)"
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.background = "#F36B12"
                  e.currentTarget.style.transform = "translateY(0)"
                }}
              >
                <span>Explore Products</span>
                <span style={{ fontSize: "16px" }}>&rarr;</span>
              </Link>

              <Link
                href="/about"
                style={{
                  background: "#FFFFFF",
                  color: "#17191C",
                  border: "1.5px solid #E5E5E5",
                  padding: "14px 30px",
                  borderRadius: "8px",
                  fontWeight: 700,
                  fontSize: "14.5px",
                  letterSpacing: "0.02em",
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  transition: "all 0.2s ease",
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.borderColor = "#F36B12"
                  e.currentTarget.style.color = "#F36B12"
                  e.currentTarget.style.background = "#FFF0E5"
                  e.currentTarget.style.transform = "translateY(-1px)"
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.borderColor = "#E5E5E5"
                  e.currentTarget.style.color = "#17191C"
                  e.currentTarget.style.background = "#FFFFFF"
                  e.currentTarget.style.transform = "translateY(0)"
                }}
              >
                <span>About CLASPO</span>
              </Link>
            </div>

            {/* Feature Pills */}
            <div style={{ display: "flex", alignItems: "center", gap: "24px", flexWrap: "wrap", paddingTop: "16px", borderTop: "1px solid #E5E5E5" }}>
              {[
                { icon: "🏠", text: "Smart Home Solutions" },
                { icon: "✨", text: "Practical Everyday Utility" },
                { icon: "🚚", text: "Free Delivery Above ₹899" },
              ].map(item => (
                <div key={item.text} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 600, color: "#17191C" }}>
                  <span>{item.icon}</span>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* ── Right Showcase ── */}
          <div style={{ position: "relative" }}>
            {/* Card Frame */}
            <div
              style={{
                background: "#FFFFFF",
                borderRadius: "16px",
                border: "1px solid #E5E5E5",
                boxShadow: "0 12px 36px rgba(0, 0, 0, 0.06)",
                padding: "24px",
                position: "relative",
              }}
            >
              {/* Product / Offer Tag */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", marginBottom: "16px" }}>
                <span
                  style={{
                    background: "#F36B12",
                    color: "#FFFFFF",
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "4px 10px",
                    borderRadius: "4px",
                  }}
                >
                  {showingCouponSlide && liveCoupon
                    ? `Special Offer • ${liveCoupon.discountPercentage}% OFF`
                    : current.tag}
                </span>
              </div>

              {/* Main Image Showcase */}
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  height: "340px",
                  borderRadius: "12px",
                  overflow: "hidden",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {showingCouponSlide && liveCoupon ? (
                  <>
                    <Image
                      key={liveCoupon.bannerImageUrl}
                      src={liveCoupon.bannerImageUrl}
                      alt={`Save ${liveCoupon.discountPercentage}% with coupon ${liveCoupon.couponCode}`}
                      fill
                      unoptimized={true}
                      sizes="(max-width: 768px) 100vw, 50vw"
                      style={{
                        objectFit: "cover",
                      }}
                      priority
                    />
                    <div
                      style={{
                        position: "absolute",
                        inset: 0,
                        background:
                          "linear-gradient(to top, rgba(17, 24, 39, 0.88) 0%, rgba(17, 24, 39, 0.32) 55%, rgba(17, 24, 39, 0.08) 100%)",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "flex-end",
                        padding: "16px",
                        gap: "10px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-end",
                          justifyContent: "space-between",
                          gap: "12px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <div
                            style={{
                              display: "inline-block",
                              background: "#F36B12",
                              color: "#FFFFFF",
                              fontSize: "13px",
                              fontWeight: 800,
                              padding: "4px 10px",
                              borderRadius: "6px",
                              marginBottom: "6px",
                            }}
                          >
                            {liveCoupon.discountPercentage}% OFF
                          </div>
                          <div
                            style={{
                              fontSize: "clamp(10.5px, 1.8vw, 12px)",
                              fontWeight: 600,
                              color: "#F3F4F6",
                              lineHeight: 1.4,
                              textShadow: "0 1px 2px rgba(0,0,0,0.45)",
                            }}
                          >
                            {formatBannerValidityRange(liveCoupon.validFrom, liveCoupon.validTill)}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleCopyCoupon}
                          title="Copy coupon code"
                          style={{
                            background: "rgba(255, 255, 255, 0.96)",
                            color: "#17191C",
                            border: "2px dashed #F36B12",
                            borderRadius: "8px",
                            padding: "8px 14px",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "8px",
                            boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "monospace",
                              fontWeight: 900,
                              fontSize: "15px",
                              letterSpacing: "0.1em",
                            }}
                          >
                            {liveCoupon.couponCode}
                          </span>
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 800,
                              color: copiedCode ? "#059669" : "#F36B12",
                              textTransform: "uppercase",
                            }}
                          >
                            {copiedCode ? "Copied!" : "Copy"}
                          </span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <Image
                    key={current.img}
                    src={current.img}
                    alt={current.title}
                    fill
                    unoptimized={true}
                    sizes="(max-width: 768px) 100vw, 50vw"
                    style={{
                      objectFit: "contain",
                      padding: "20px",
                      transition: "transform 0.4s ease",
                    }}
                    priority
                  />
                )}
              </div>

              {/* Title & Shop Button */}
              <div style={{ marginTop: "18px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px" }}>
                <div>
                  <h3 style={{ fontSize: "17px", fontWeight: 800, color: "#17191C", margin: 0 }}>
                    {showingCouponSlide && liveCoupon
                      ? `Save ${liveCoupon.discountPercentage}% Storewide`
                      : current.title}
                  </h3>
                  <div style={{ fontSize: "12px", color: "#747474", marginTop: "4px" }}>
                    {showingCouponSlide && liveCoupon
                      ? `Apply code ${liveCoupon.couponCode} at checkout • One-time use per customer`
                      : current.subtitle}
                  </div>
                </div>

                <Link
                  href={showingCouponSlide ? "/products" : current.href}
                  style={{
                    background: "#FFF0E5",
                    color: "#F36B12",
                    border: "1px solid rgba(243, 107, 18, 0.3)",
                    padding: "9px 16px",
                    borderRadius: "6px",
                    fontSize: "12.5px",
                    fontWeight: 700,
                    textDecoration: "none",
                    whiteSpace: "nowrap",
                    transition: "all 0.2s",
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = "#F36B12"
                    e.currentTarget.style.color = "#FFFFFF"
                    e.currentTarget.style.borderColor = "#F36B12"
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = "#FFF0E5"
                    e.currentTarget.style.color = "#F36B12"
                    e.currentTarget.style.borderColor = "rgba(243, 107, 18, 0.3)"
                  }}
                >
                  {showingCouponSlide ? "Shop Offer →" : "View Details →"}
                </Link>
              </div>

              {/* Slider Pagination Dots */}
              <div style={{ display: "flex", justifyContent: "center", gap: "8px", marginTop: "20px" }}>
                {Array.from({ length: totalSlides }).map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveSlide(idx)}
                    aria-label={`Go to slide ${idx + 1}`}
                    style={{
                      width: activeSlide === idx ? "26px" : "8px",
                      height: "8px",
                      borderRadius: "4px",
                      background: activeSlide === idx ? "#F36B12" : "#E5E5E5",
                      border: "none",
                      cursor: "pointer",
                      padding: 0,
                      transition: "all 0.3s ease",
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

"use client"

import Link from "next/link"
import { useState } from "react"

function TruckIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <rect x="1" y="3" width="15" height="13" />
      <polygon points="16 8 20 8 23 11 23 16 16 16 8" />
      <circle cx="5.5" cy="18.5" r="2.5" />
      <circle cx="18.5" cy="18.5" r="2.5" />
    </svg>
  )
}

interface FreeShippingBannerProps {
  variant: "floating" | "cart" | "checkout"
}

export default function FreeShippingBanner({ variant }: FreeShippingBannerProps) {
  const [dismissed, setDismissed] = useState(false)

  if (variant === "floating") {
    if (dismissed) return null

    return (
      <div
        role="region"
        aria-label="Free shipping promotion"
        style={{
          position: "fixed",
          top: 86,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 90,
          maxWidth: "calc(100vw - 24px)",
          width: "max-content",
          background: "linear-gradient(135deg, #F36B12 0%, #D9570A 100%)",
          color: "#FFFFFF",
          borderRadius: 9999,
          padding: "9px 14px 9px 18px",
          border: "1px solid rgba(255, 255, 255, 0.28)",
          boxShadow: "0 6px 20px rgba(243, 107, 18, 0.34)",
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <Link
          href="/products"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            color: "#FFFFFF",
            textDecoration: "none",
            fontFamily: "var(--font-sora), sans-serif",
            fontSize: "clamp(11.5px, 2.8vw, 13.5px)",
            fontWeight: 800,
            letterSpacing: "0.03em",
            lineHeight: 1.25,
          }}
        >
          <TruckIcon size={17} />
          <span>FREE SHIPPING ON ORDERS OF ₹899 &amp; ABOVE!</span>
        </Link>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss free shipping announcement"
          style={{
            background: "rgba(255, 255, 255, 0.18)",
            border: "none",
            color: "#FFFFFF",
            width: 22,
            height: 22,
            borderRadius: "50%",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            fontSize: 14,
            lineHeight: 1,
            flexShrink: 0,
          }}
        >
          ×
        </button>
      </div>
    )
  }

  if (variant === "cart") {
    return (
      <div
        role="note"
        aria-label="Free shipping promotion"
        style={{
          marginBottom: 28,
          padding: "16px 22px",
          borderRadius: 12,
          background: "#FFF4ED",
          border: "2px solid #F36B12",
          boxShadow: "0 4px 14px rgba(243, 107, 18, 0.12)",
          display: "flex",
          alignItems: "center",
          gap: 14,
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            width: 40,
            height: 40,
            borderRadius: 10,
            background: "#F36B12",
            color: "#FFFFFF",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <TruckIcon size={20} />
        </div>
        <div>
          <div
            style={{
              fontFamily: "var(--font-sora), sans-serif",
              fontSize: "clamp(16px, 2.2vw, 20px)",
              fontWeight: 800,
              color: "#D9570A",
              lineHeight: 1.3,
              letterSpacing: "0.01em",
            }}
          >
            GET FREE SHIPPING ON PURCHASES OF ₹899 &amp; ABOVE!
          </div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#303638", marginTop: 2 }}>
            Standard delivery charges apply on orders below ₹899.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      role="note"
      aria-label="Free shipping promotion"
      style={{
        marginBottom: 18,
        padding: "12px 14px",
        borderRadius: 10,
        background: "#FFF4ED",
        border: "1.5px solid #F36B12",
        display: "flex",
        alignItems: "center",
        gap: 10,
      }}
    >
      <span
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          background: "#F36B12",
          color: "#FFFFFF",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <TruckIcon size={16} />
      </span>
      <span
        style={{
          fontFamily: "var(--font-sora), sans-serif",
          fontSize: "clamp(14.5px, 1.4vw, 16px)",
          fontWeight: 800,
          color: "#D9570A",
          lineHeight: 1.3,
          letterSpacing: "0.01em",
        }}
      >
        GET FREE SHIPPING ON PURCHASES OF ₹899 &amp; ABOVE!
      </span>
    </div>
  )
}

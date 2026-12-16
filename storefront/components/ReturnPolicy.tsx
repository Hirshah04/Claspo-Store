import Link from "next/link"

export const RETURN_POLICY_WINDOW_DAYS = 7

export default function ReturnPolicy({ variant = "full" }: { variant?: "full" | "compact" }) {
  if (variant === "compact") {
    return (
      <div
        style={{
          marginBottom: 22,
          padding: "14px 16px",
          background: "#FFF8F3",
          border: "1px solid #FED7AA",
          borderRadius: 10,
          fontSize: 13,
          color: "#374151",
          lineHeight: 1.55,
        }}
      >
        <div style={{ fontWeight: 800, color: "#17191C", marginBottom: 4, display: "flex", alignItems: "center", gap: 6 }}>
          <span>↩</span>
          <span>CLASPO Return Policy ({RETURN_POLICY_WINDOW_DAYS}-Day Full Order Return)</span>
        </div>
        <div>
          Eligible within <strong>{RETURN_POLICY_WINDOW_DAYS} days</strong> of delivery for the{" "}
          <strong>complete order</strong> (partial returns are not supported). Approved returns are verified upon receipt and credited to your{" "}
          <Link href="/wallet" style={{ color: "#D9570A", fontWeight: 700, textDecoration: "underline" }}>
            CLASPO Wallet
          </Link>{" "}
          rather than refunded to the original payment method.
        </div>
      </div>
    )
  }

  return (
    <div>
      <div style={{ marginBottom: 24 }}>
        <div className="lbl" style={{ marginBottom: 8 }}>RETURN &amp; WALLET CREDIT POLICY</div>
        <h2 className="D3" style={{ fontSize: "clamp(20px, 2.5vw, 28px)", color: "#17191C", margin: 0 }}>
          CLASPO Return Policy
        </h2>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
        <div style={{ background: "#FAFAFA", border: "1px solid #E5E5E5", borderRadius: 12, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#F36B12", textTransform: "uppercase", marginBottom: 6 }}>
            1. Eligibility &amp; Return Period
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.6 }}>
            Orders may be returned within <strong>{RETURN_POLICY_WINDOW_DAYS} days</strong> after the order is marked{" "}
            <strong>Delivered / Collected by Customer</strong>. Return requests must be submitted from your{" "}
            <Link href="/track-order" style={{ color: "#D9570A", fontWeight: 700, textDecoration: "underline" }}>
              Order Tracking
            </Link>{" "}
            page.
          </p>
        </div>

        <div style={{ background: "#FAFAFA", border: "1px solid #E5E5E5", borderRadius: 12, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#F36B12", textTransform: "uppercase", marginBottom: 6 }}>
            2. Full Order Returns Only
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.6 }}>
            Return requests apply to the <strong>entire order</strong>, including all products, packs, and quantities in that order. Partial item or partial quantity returns are not available.
          </p>
        </div>

        <div style={{ background: "#FAFAFA", border: "1px solid #E5E5E5", borderRadius: 12, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#F36B12", textTransform: "uppercase", marginBottom: 6 }}>
            3. Approval &amp; Verification
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.6 }}>
            Each return follows a verified workflow:{" "}
            <strong>Requested → Approved → Return Received → Wallet Credited</strong>. Our team reviews your reason and supporting photos before pickup/receipt verification.
          </p>
        </div>

        <div style={{ background: "#FAFAFA", border: "1px solid #E5E5E5", borderRadius: 12, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#F36B12", textTransform: "uppercase", marginBottom: 6 }}>
            4. CLASPO Wallet Credit
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#374151", lineHeight: 1.6 }}>
            Once the returned order is received and verified, the approved return amount is credited directly to your{" "}
            <Link href="/wallet" style={{ color: "#D9570A", fontWeight: 700, textDecoration: "underline" }}>
              CLASPO Wallet
            </Link>{" "}
            (not refunded to the original payment method) and can be applied toward future orders at checkout.
          </p>
        </div>
      </div>
    </div>
  )
}

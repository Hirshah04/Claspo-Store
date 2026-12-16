import type { Metadata } from "next"
import ReturnPolicy from "@/components/ReturnPolicy"

export const metadata: Metadata = {
  title: "Return & Refund Policy",
  description: "CLASPO Return & Refund Policy — 7-day full-order returns and CLASPO Wallet credits.",
}

export default function ReturnPolicyPage() {
  return (
    <main style={{ paddingTop: 120, paddingBottom: 100, background: "var(--bg)" }}>
      <div className="W" style={{ maxWidth: 960 }}>
        <h1 className="D2" style={{ marginBottom: 16 }}>
          Return &amp; Refund Policy
        </h1>
        <p style={{ color: "var(--text2)", marginBottom: 36 }}>
          Review our return eligibility window, full-order return rules, and CLASPO Wallet credit process.
        </p>

        <ReturnPolicy variant="full" />
      </div>
    </main>
  )
}

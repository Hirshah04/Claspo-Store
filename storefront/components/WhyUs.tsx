import Image from "next/image"

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

const FEATS = [
  {
    t: "Practical Innovation",
    d: "Thoughtful household and vehicle essentials designed to simplify everyday storage, bathing, and cleaning tasks.",
  },
  {
    t: "Purpose-Built Selection",
    d: "From airtight vacuum seals to multi-stage shower filtration and dense microfiber weaves, every item has a clear job.",
  },
  {
    t: "Affordable Convenience",
    d: "Practical everyday upgrades that organize wardrobes, bathrooms, and cars cleanly without steep price tags.",
  },
  {
    t: "Everyday Functionality",
    d: "Hassle-free setups with drill-free adhesive wall hooks and inline shower fittings ready in minutes.",
  },
  {
    t: "Customer-Centric Support",
    d: "Seamless online checkout in INR, PIN-code shipping transparency, and responsive help at info@claspo.store.",
  },
  {
    t: "Clean & Organized Spaces",
    d: "Keeping wardrobes compact, bathroom water clearer, towels soft, and vehicles spotless inside and out.",
  },
]

export default function WhyUs() {
  return (
    <section className="sec" style={{ background: "#F5F5F5", padding: "84px 0", borderBottom: "1px solid #E5E5E5" }}>
      <div className="W">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))",
            gap: 48,
            alignItems: "center",
          }}
        >
          {/* Left Media with floating badges */}
          <div style={{ position: "relative" }}>
            <div
              style={{
                position: "relative",
                width: "100%",
                aspectRatio: "4/3",
                borderRadius: 16,
                overflow: "hidden",
                boxShadow: "0 8px 28px rgba(0, 0, 0, 0.06)",
                border: "1px solid #E5E5E5",
              }}
            >
              <Image
                src="https://res.cloudinary.com/zix98rqa/image/upload/v1796105989/claspo/products/blog/images/blog_shower_water_filter.jpg"
                alt="CLASPO Water Shower Filter and plush bath towels"
                fill
                style={{ objectFit: "cover" }}
                sizes="(max-width: 768px) 100vw, 50vw"
              />
            </div>

            {/* Floating Trust Card 1 */}
            <div
              style={{
                position: "absolute",
                top: -16,
                right: -10,
                background: "#FFFFFF",
                borderRadius: 10,
                padding: "14px 20px",
                boxShadow: "0 6px 20px rgba(0, 0, 0, 0.08)",
                border: "1px solid #E5E5E5",
                display: "flex",
                alignItems: "center",
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 8,
                  background: "#FFF0E5",
                  border: "1px solid rgba(243, 107, 18, 0.25)",
                  color: "#F36B12",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: 16,
                }}
              >
                ✓
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#17191C" }}>Smart Living</div>
                <div style={{ fontSize: 11, color: "#747474" }}>Designed for Real Homes</div>
              </div>
            </div>

            {/* Floating Trust Card 2 */}
            <div
              style={{
                position: "absolute",
                bottom: -16,
                left: -10,
                background: "#FFFFFF",
                borderRadius: 10,
                padding: "14px 20px",
                boxShadow: "0 6px 20px rgba(0, 0, 0, 0.08)",
                border: "1px solid #E5E5E5",
                display: "flex",
                alignItems: "center",
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 8,
                  background: "#F36B12",
                  color: "#FFFFFF",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                  fontSize: 14,
                  boxShadow: "0 2px 8px rgba(243, 107, 18, 0.35)",
                }}
              >
                ★
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#17191C" }}>Top Rated Utility</div>
                <div style={{ fontSize: 11, color: "#747474" }}>Smart Home Solutions</div>
              </div>
            </div>
          </div>

          {/* Right Text & Feature Items */}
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
                marginBottom: 16,
              }}
            >
              Why CLASPO
            </div>

            <h2
              style={{
                fontSize: "clamp(28px, 3.8vw, 40px)",
                fontWeight: 800,
                color: "#17191C",
                letterSpacing: "-0.02em",
                lineHeight: 1.2,
                marginBottom: 16,
              }}
            >
              Small Solutions.<br />
              <span style={{ color: "#F36B12" }}>Big Difference.</span>
            </h2>

            <p style={{ fontSize: 16, color: "#747474", lineHeight: 1.6, marginBottom: 28 }}>
              From smarter storage to everyday household essentials, discover products that bring convenience, functionality, and simplicity into your daily routine.
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
              {FEATS.map(({ t, d }) => (
                <div
                  key={t}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 12,
                    background: "#FFFFFF",
                    padding: "16px 18px",
                    borderRadius: 10,
                    border: "1px solid #E5E5E5",
                    boxShadow: "0 2px 6px rgba(0,0,0,0.02)",
                  }}
                >
                  <div
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 6,
                      background: "#FFF0E5",
                      border: "1px solid rgba(243, 107, 18, 0.25)",
                      color: "#F36B12",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      marginTop: 2,
                    }}
                  >
                    <CheckIcon />
                  </div>
                  <div>
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: "#17191C", marginBottom: 2 }}>
                      {t}
                    </div>
                    <div style={{ fontSize: 13, color: "#747474", lineHeight: 1.5 }}>
                      {d}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

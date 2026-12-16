"use client"

import { useState, useRef, useEffect, useCallback } from "react"
import Script from "next/script"

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string
          theme?: "light" | "dark" | "auto"
          callback?: (token: string) => void
          "expired-callback"?: () => void
          "error-callback"?: () => void
        }
      ) => string
      reset: (widgetId?: string) => void
      remove: (widgetId?: string) => void
    }
  }
}

const s = {
  input: {
    width: "100%", boxSizing: "border-box" as const,
    padding: "14px 18px", background: "var(--cBg)",
    border: "1px solid var(--bd)", borderRadius: 10,
    color: "var(--text)", fontSize: 15, outline: "none",
    fontFamily: "inherit",
    transition: "border-color 0.2s",
  },
  label: {
    display: "block" as const, fontSize: 13, fontWeight: 600 as const,
    color: "var(--text2)", marginBottom: 8,
    textTransform: "uppercase" as const, letterSpacing: "0.05em",
  },
}

export default function ContactClient({ turnstileSiteKey = "" }: { turnstileSiteKey?: string }) {
  const [form, setForm] = useState({ name: "", email: "", phone: "", subject: "", message: "", honeypot: "" })
  const [status, setStatus] = useState<"idle" | "sending" | "success" | "error">("idle")
  const [turnstileToken, setTurnstileToken] = useState("")
  const [widgetReady, setWidgetReady] = useState(false)
  const isSubmitting = useRef(false)
  const widgetRef = useRef<HTMLDivElement | null>(null)
  const widgetIdRef = useRef<string | null>(null)
  const [errorMsg, setErrorMsg] = useState("")

  const renderWidget = useCallback(() => {
    if (!turnstileSiteKey || !widgetRef.current || !window.turnstile) return false
    if (widgetIdRef.current) return true
    widgetIdRef.current = window.turnstile.render(widgetRef.current, {
      sitekey: turnstileSiteKey,
      theme: "light",
      callback: (token: string) => {
        setTurnstileToken(token)
        setErrorMsg("")
      },
      "expired-callback": () => {
        setTurnstileToken("")
      },
      "error-callback": () => {
        setTurnstileToken("")
        setErrorMsg("Cloudflare Turnstile failed to load. Check that localhost is allowed in your Turnstile widget settings.")
      },
    })
    setWidgetReady(true)
    return true
  }, [turnstileSiteKey])

  useEffect(() => {
    if (!turnstileSiteKey || status === "success") return
    if (renderWidget()) return

    const timer = window.setInterval(() => {
      if (renderWidget()) {
        window.clearInterval(timer)
      }
    }, 150)

    return () => window.clearInterval(timer)
  }, [turnstileSiteKey, status, renderWidget])

  useEffect(() => {
    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current)
        widgetIdRef.current = null
      }
    }
  }, [])

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting.current) return

    if (turnstileSiteKey && !turnstileToken) {
      setErrorMsg("Please complete the Cloudflare verification before sending.")
      setStatus("error")
      return
    }

    isSubmitting.current = true
    setStatus("sending")
    setErrorMsg("")
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, turnstileToken }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setStatus("success")
      setForm({ name: "", email: "", phone: "", subject: "", message: "", honeypot: "" })
      setTurnstileToken("")
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current)
        widgetIdRef.current = null
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Something went wrong")
      setStatus("error")
      setTurnstileToken("")
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current)
      }
    } finally {
      isSubmitting.current = false
    }
  }

  return (
    <div id="contact" className="contact-page-wrap" style={{ minHeight: "100vh", paddingTop: 160, paddingBottom: 80 }}>
      {turnstileSiteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onLoad={() => {
            renderWidget()
          }}
        />
      )}
      <div className="W">
        <div className="contact-layout" style={{ display: "grid", gridTemplateColumns: "1fr 1.8fr", gap: 80, alignItems: "start" }}>

          {/* Left — Info */}
          <div className="contact-info-col" style={{ position: "sticky", top: 104 }}>
            <div className="lbl" style={{ marginBottom: 16 }}>GET IN TOUCH</div>
            <h1 className="D2" style={{ marginBottom: 24, lineHeight: 1.1 }}>We&apos;re Here to Help.</h1>
            <p className="Bd" style={{ marginBottom: 40, color: "var(--text2)" }}>
              Have a question about our Vacuum Bags, Adhesive Hooks, Towels, Water Shower Filter, Car Care Kit, or an ongoing order? Our friendly customer support team is always ready to assist you.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              {[
                {
                  label: "Email", value: "info@claspo.store",
                  icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="20" height="20"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>),
                },
                {
                  label: "Phone", value: "+91 6351854283",
                  icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="20" height="20"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.35 2 2 0 0 1 3.6 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 6.07 6.07l.95-.95a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>),
                },
                {
                  label: "Address", value: "306, Radhe Kishan Arista, oppo. Hirabhai Tower, Maninagar, Ahmedabad, Gujarat - 380008",
                  icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="20" height="20"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>),
                },
                {
                  label: "Hours", value: "Monday – Friday: 8:00 AM – 6:00 PM",
                  icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="20" height="20"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>),
                },
              ].map((item) => (
                <div key={item.label} style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                  <div style={{
                    width: 44, height: 44, borderRadius: 12, flexShrink: 0,
                    background: "#FFF0E5", border: "1px solid rgba(243, 107, 18, 0.2)",
                    color: "#F36B12",
                    display: "flex", alignItems: "center", justifyContent: "center",
                  }}>{item.icon}</div>
                  <div>
                    <div style={{ fontSize: 12, color: "var(--text2)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>{item.label}</div>
                    <div style={{ fontSize: 15, color: "var(--text)" }}>{item.value}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right — Form */}
          <div style={{ background: "var(--cBg)", border: "1px solid var(--bd)", borderRadius: "var(--rL)", padding: "48px 56px" }}>
            {/* Form header */}
            <div style={{ marginBottom: 32, paddingBottom: 28, borderBottom: "1px solid var(--bd)" }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--acc)", marginBottom: 10 }}>Get In Touch</div>
              <h2 style={{ fontFamily: "var(--font-sora)", fontSize: 24, fontWeight: 800, color: "var(--text)", marginBottom: 8 }}>Send Us a Message</h2>
              <p style={{ fontSize: 14, color: "var(--text2)", margin: 0, lineHeight: 1.6 }}>For product inquiries, order assistance, or customer care &mdash; fill out the form below and we&apos;ll respond within 1–2 business days.</p>
            </div>
            {status === "success" ? (
              <div style={{ textAlign: "center", padding: "40px 0" }}>
                <div style={{ display: "flex", justifyContent: "center", marginBottom: 20 }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="var(--acc)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="56" height="56">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                    <polyline points="22 4 12 14.01 9 11.01"/>
                  </svg>
                </div>
                <h2 style={{ fontFamily: "var(--font-sora)", fontWeight: 800, marginBottom: 12 }}>Message Sent!</h2>
                <p style={{ color: "var(--text2)", marginBottom: 24 }}>
                  Thanks for reaching out. We&apos;ve sent you a confirmation email and will reply within 1–2 business days.
                </p>
                <button
                  onClick={() => setStatus("idle")}
                  style={{
                    padding: "10px 24px", background: "#F36B12", color: "#fff",
                    border: "none", borderRadius: 8, fontWeight: 700, cursor: "pointer",
                    boxShadow: "0 4px 12px rgba(243, 107, 18, 0.3)",
                  }}
                >Send Another Message</button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: "grid", gap: 22 }}>
                <div className="fields-2col" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                  <div>
                    <label style={s.label}>Full Name *</label>
                    <input style={s.input} value={form.name} onChange={set("name")} required placeholder="John Doe" />
                  </div>
                  <div>
                    <label style={s.label}>Email Address *</label>
                    <input style={s.input} type="email" value={form.email} onChange={set("email")} required placeholder="john@company.com" />
                  </div>
                </div>

                <div className="fields-2col" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                  <div>
                    <label style={s.label}>Phone Number *</label>
                    <input style={s.input} type="tel" name="phone" value={form.phone} onChange={set("phone")} required placeholder="+1 (000) 000-0000" />
                  </div>
                  <div>
                    <label style={s.label}>Subject *</label>
                    <select style={s.input} value={form.subject} onChange={set("subject")} required>
                      <option value="">Select a topic…</option>
                      <option>Product Inquiry</option>
                      <option>Order Support</option>
                      <option>Partnership / B2B</option>
                      <option>General Question</option>
                      <option>Other</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label style={s.label}>Message *</label>
                  <textarea
                    style={{ ...s.input, minHeight: 160, resize: "vertical" }}
                    value={form.message}
                    onChange={set("message")}
                    required
                    minLength={10}
                    placeholder="Tell us about your project, quantities, timeline, or any technical requirements…"
                  />
                </div>

                {/* Honeypot — hidden from real users */}
                <input
                  type="text"
                  value={form.honeypot}
                  onChange={set("honeypot")}
                  style={{ display: "none" }}
                  tabIndex={-1}
                  autoComplete="off"
                />

                {status === "error" && (
                  <div style={{
                    padding: "12px 16px", background: "rgba(239,68,68,0.08)",
                    border: "1px solid rgba(239,68,68,0.3)", borderRadius: 8,
                    color: "#ef4444", fontSize: 14,
                  }}>{errorMsg}</div>
                )}

                {turnstileSiteKey && (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      minHeight: 65,
                    }}
                  >
                    <div ref={widgetRef} />
                    {!widgetReady && (
                      <span style={{ fontSize: 12, color: "var(--textM)" }}>
                        Loading security verification…
                      </span>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={status === "sending"}
                  className="btn bp"
                  style={{
                    width: "100%", justifyContent: "center",
                    opacity: status === "sending" ? 0.65 : 1,
                    cursor: status === "sending" ? "not-allowed" : "pointer",
                  }}
                >
                  {status === "sending" ? "Sending…" : "Send Message →"}
                </button>

                <p style={{ fontSize: 12, color: "var(--textM)", textAlign: "center", margin: 0 }}>
                  Your message is saved securely. We respond within 1–2 business days.
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

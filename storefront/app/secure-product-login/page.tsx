"use client"

import { useState, Suspense } from "react"
import { useSearchParams } from "next/navigation"
import Image from "next/image"
import "@/styles/product-manager.css"

function LoginFormContent() {
  const searchParams = useSearchParams()
  const errorParam = searchParams.get("error")
  const modeParam = searchParams.get("mode")
  const resetToken = searchParams.get("token") || ""
  const resetEmail = searchParams.get("email") || ""

  const [view, setView] = useState<"login" | "forgot" | "reset">(
    modeParam === "reset" && resetToken ? "reset" : "login"
  )
  const [email, setEmail] = useState(resetEmail)
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [successMsg, setSuccessMsg] = useState("")
  const [error, setError] = useState(
    errorParam === "unauthorized"
      ? "Your manager session has expired or requires authentication. Please sign in."
      : errorParam === "invalid_credentials"
      ? "Invalid credentials or unauthorized account."
      : ""
  )
  const [showPassword, setShowPassword] = useState(false)

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    const targetEmail = email.trim()
    if (!targetEmail) {
      setError("Please enter your manager email address.")
      return
    }
    setError("")
    setSuccessMsg("")
    setLoading(true)
    try {
      const res = await fetch("/api/product-manager/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || "Unable to send reset email.")
      } else {
        setSuccessMsg(
          data?.message ||
            "If an active manager account exists for this email, a password reset link has been sent."
        )
      }
    } catch {
      setError("Unable to reach authentication service. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    if (password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.")
      return
    }
    setError("")
    setSuccessMsg("")
    setLoading(true)
    try {
      const res = await fetch("/api/product-manager/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: resetEmail || undefined,
          token: resetToken,
          password,
          confirmPassword,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || "Unable to reset password.")
      } else {
        setSuccessMsg(data?.message || "Password updated. You can now sign in.")
        setPassword("")
        setConfirmPassword("")
      }
    } catch {
      setError("Unable to reach authentication service. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return

    const targetEmail = email.trim()
    const targetPassword = password

    if (!targetEmail || !targetPassword) {
      setError("Please enter your manager email and password.")
      return
    }

    setError("")
    setLoading(true)

    try {
      const res = await fetch("/api/product-manager/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.success) {
        setError(data?.error || "Invalid credentials or unauthorized account.")
        setLoading(false)
        return
      }

      window.location.href = "/secure-product-manager"
    } catch {
      setError("Unable to reach authentication service. Please try again.")
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        width: "100%",
        maxWidth: 440,
        background: "#FFFFFF",
        borderRadius: 16,
        boxShadow: "0 20px 50px rgba(0, 0, 0, 0.4)",
        padding: "clamp(24px, 5vw, 40px) clamp(18px, 5vw, 36px)",
        boxSizing: "border-box",
      }}
    >
      {/* Header */}
      <div style={{ textAlign: "center", marginBottom: 28 }}>
        <div style={{ position: "relative", width: 150, height: 46, margin: "0 auto 16px" }}>
          <Image
            src="/images/claspo-latest-logo.png"
            alt="CLASPO"
            fill
            style={{ objectFit: "contain" }}
            priority
            unoptimized
          />
        </div>
        <div
          style={{
            display: "inline-block",
            background: "#FFF4ED",
            color: "#F36B12",
            border: "1px solid #FFE4D1",
            fontSize: 11,
            fontWeight: 800,
            textTransform: "uppercase",
            padding: "4px 10px",
            borderRadius: 6,
            letterSpacing: "0.08em",
            marginBottom: 10,
          }}
        >
          Authorized Portal Access
        </div>
        <h1
          style={{
            fontSize: 22,
            fontWeight: 800,
            color: "#17191C",
            margin: "0 0 6px",
            letterSpacing: "-0.02em",
          }}
        >
          {view === "forgot"
            ? "Reset Manager Password"
            : view === "reset"
            ? "Set New Password"
            : "Product Management"}
        </h1>
        <p style={{ fontSize: 13.5, color: "#6B7280", margin: 0 }}>
          {view === "forgot"
            ? "Enter your registered manager email to receive a reset link."
            : view === "reset"
            ? "Choose a strong new password (at least 8 characters)."
            : "Restricted to authorized product operations only."}
        </p>
      </div>

      {/* Success Alert */}
      {successMsg && (
        <div
          style={{
            padding: "12px 16px",
            background: "#ECFDF5",
            border: "1px solid #A7F3D0",
            borderRadius: 8,
            color: "#065F46",
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 20,
            lineHeight: 1.4,
          }}
        >
          ✓ {successMsg}
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div
          style={{
            padding: "12px 16px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: 8,
            color: "#DC2626",
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 20,
            lineHeight: 1.4,
          }}
        >
          {error}
        </div>
      )}

      {/* Forms */}
      {view === "forgot" ? (
        <form onSubmit={handleForgotSubmit} noValidate>
          <div style={{ marginBottom: 22 }}>
            <label
              style={{
                display: "block",
                fontSize: 13,
                fontWeight: 700,
                color: "#374151",
                marginBottom: 6,
              }}
            >
              Manager Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your manager email"
              required
              autoComplete="username"
              style={{
                width: "100%",
                padding: "12px 14px",
                border: "1.5px solid #E5E7EB",
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                color: "#17191C",
                background: "#FAFAFA",
                boxSizing: "border-box",
                outline: "none",
              }}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%",
              padding: "13px 20px",
              background: "#F36B12",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              fontSize: 14.5,
              fontWeight: 700,
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.7 : 1,
              marginBottom: 12,
            }}
          >
            {loading ? "Sending Reset Link…" : "Send Reset Link"}
          </button>

          <button
            type="button"
            onClick={() => {
              setView("login")
              setError("")
              setSuccessMsg("")
            }}
            style={{
              width: "100%",
              padding: "10px 16px",
              background: "transparent",
              color: "#4B5563",
              border: "1px solid #E5E7EB",
              borderRadius: 8,
              fontSize: 13.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            ← Back to Sign In
          </button>
        </form>
      ) : view === "reset" ? (
        <form onSubmit={handleResetSubmit} noValidate>
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
              <label style={{ fontSize: 13, fontWeight: 700, color: "#374151" }}>
                New Password
              </label>
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                style={{
                  background: "none",
                  border: "none",
                  fontSize: 12,
                  color: "#F36B12",
                  fontWeight: 600,
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              required
              minLength={8}
              style={{
                width: "100%",
                padding: "12px 14px",
                border: "1.5px solid #E5E7EB",
                borderRadius: 8,
                fontSize: 14,
                boxSizing: "border-box",
                outline: "none",
              }}
            />
          </div>

          <div style={{ marginBottom: 22 }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
              Confirm Password
            </label>
            <input
              type={showPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              required
              minLength={8}
              style={{
                width: "100%",
                padding: "12px 14px",
                border: "1.5px solid #E5E7EB",
                borderRadius: 8,
                fontSize: 14,
                boxSizing: "border-box",
                outline: "none",
              }}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%",
              padding: "13px 20px",
              background: "#F36B12",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              fontSize: 14.5,
              fontWeight: 700,
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.7 : 1,
              marginBottom: 12,
            }}
          >
            {loading ? "Updating Password…" : "Update Password"}
          </button>

          <button
            type="button"
            onClick={() => {
              setView("login")
              setError("")
              setSuccessMsg("")
              window.history.replaceState({}, "", "/secure-product-login")
            }}
            style={{
              width: "100%",
              padding: "10px 16px",
              background: "transparent",
              color: "#4B5563",
              border: "1px solid #E5E7EB",
              borderRadius: 8,
              fontSize: 13.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            ← Back to Sign In
          </button>
        </form>
      ) : (
      <form
        onSubmit={handleSubmit}
        action="/api/product-manager/auth/login"
        method="POST"
        noValidate
      >
        <div style={{ marginBottom: 18 }}>
          <label
            style={{
              display: "block",
              fontSize: 13,
              fontWeight: 700,
              color: "#374151",
              marginBottom: 6,
            }}
          >
            Authorized Email
          </label>
          <input
            type="email"
            name="email"
            id="pm-email-input"
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter authorized manager email"
            required
            autoComplete="username"
            style={{
              width: "100%",
              padding: "12px 14px",
              border: "1.5px solid #E5E7EB",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
              color: "#17191C",
              background: "#FAFAFA",
              boxSizing: "border-box",
              outline: "none",
              transition: "border-color 0.15s",
            }}
            onFocus={(e) => (e.currentTarget.style.borderColor = "#F36B12")}
            onBlur={(e) => (e.currentTarget.style.borderColor = "#E5E7EB")}
          />
        </div>

        <div style={{ marginBottom: 26 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <label
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: "#374151",
              }}
            >
              Password
            </label>
            <button
              type="button"
              id="pm-toggle-pw-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              style={{
                background: "none",
                border: "none",
                fontSize: 12,
                color: "#F36B12",
                fontWeight: 600,
                cursor: "pointer",
                padding: 0,
              }}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          <input
            type={showPassword ? "text" : "password"}
            name="password"
            id="pm-password-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter manager password"
            required
            autoComplete="current-password"
            style={{
              width: "100%",
              padding: "12px 14px",
              border: "1.5px solid #E5E7EB",
              borderRadius: 8,
              fontSize: 14,
              boxSizing: "border-box",
              outline: "none",
              transition: "border-color 0.15s",
            }}
            onFocus={(e) => (e.currentTarget.style.borderColor = "#F36B12")}
            onBlur={(e) => (e.currentTarget.style.borderColor = "#E5E7EB")}
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          style={{
            width: "100%",
            padding: "13px 20px",
            background: "#F36B12",
            color: "#FFFFFF",
            border: "none",
            borderRadius: 8,
            fontSize: 14.5,
            fontWeight: 700,
            cursor: loading ? "not-allowed" : "pointer",
            opacity: loading ? 0.7 : 1,
            boxShadow: "0 4px 12px rgba(243, 107, 18, 0.3)",
            transition: "background 0.15s",
          }}
          onMouseEnter={(e) => {
            if (!loading) e.currentTarget.style.background = "#D9570A"
          }}
          onMouseLeave={(e) => {
            if (!loading) e.currentTarget.style.background = "#F36B12"
          }}
        >
          {loading ? "Signing In…" : "Sign In to Portal"}
        </button>

        <div style={{ textAlign: "center", marginTop: 14 }}>
          <button
            type="button"
            onClick={() => {
              setView("forgot")
              setError("")
              setSuccessMsg("")
            }}
            style={{
              background: "none",
              border: "none",
              fontSize: 13,
              color: "#F36B12",
              fontWeight: 600,
              cursor: "pointer",
              padding: 0,
            }}
          >
            Forgot password?
          </button>
        </div>
      </form>
      )}

      <div style={{ marginTop: 24, textAlign: "center", borderTop: "1px solid #F3F4F6", paddingTop: 18 }}>
        <span style={{ fontSize: 12, color: "#9CA3AF" }}>
          Protected Server Session • Role-Based Portal Access
        </span>
      </div>
    </div>
  )
}

export default function SecureProductLoginPage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "radial-gradient(circle at 50% 30%, #3a4144 0%, #1f2324 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      <Suspense fallback={<div style={{ color: "#FFF" }}>Loading portal…</div>}>
        <LoginFormContent />
      </Suspense>
    </div>
  )
}

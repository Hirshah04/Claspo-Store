import { NextResponse } from "next/server"
import crypto from "crypto"
import { z } from "zod"
import { getUserByEmail, appendPasswordReset, logUserActivity } from "@/lib/sheets"
import { sendPasswordResetEmail } from "@/lib/email"
import { rateLimit } from "@/lib/rate-limit"

const forgotSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
})

/**
 * Resolves the base application URL for password reset links and external redirects.
 * Priorities:
 * 1. APP_URL (preferred server-only configuration)
 * 2. NEXT_PUBLIC_APP_URL
 * 3. Incoming Request origin / x-forwarded-host (dynamically tracks deployed domain)
 * 4. VERCEL_PROJECT_PRODUCTION_URL / VERCEL_URL
 * 5. NEXTAUTH_URL / NEXT_PUBLIC_STORE_URL (if not localhost in production)
 * 6. Production fallback: https://claspo-store-phi-mauve.vercel.app
 * 7. Development fallback: http://localhost:3000
 */
export function getAppBaseUrl(request?: Request): string {
  if (process.env.APP_URL) {
    return process.env.APP_URL.trim().replace(/\/+$/, "")
  }
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.trim().replace(/\/+$/, "")
  }

  if (request) {
    const origin = request.headers.get("origin")
    if (origin && !origin.includes("localhost") && !origin.includes("127.0.0.1")) {
      return origin.trim().replace(/\/+$/, "")
    }

    const host = request.headers.get("x-forwarded-host") || request.headers.get("host")
    const proto = request.headers.get("x-forwarded-proto") || (host?.includes("localhost") ? "http" : "https")
    if (host && !host.includes("localhost") && !host.includes("127.0.0.1")) {
      return `${proto}://${host}`.trim().replace(/\/+$/, "")
    }
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`.trim().replace(/\/+$/, "")
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`.trim().replace(/\/+$/, "")
  }

  const envUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_STORE_URL
  if (envUrl) {
    const trimmed = envUrl.trim().replace(/\/+$/, "")
    if (process.env.NODE_ENV !== "production" || (!trimmed.includes("localhost") && !trimmed.includes("127.0.0.1"))) {
      return trimmed
    }
  }

  if (process.env.NODE_ENV === "production") {
    return "https://claspo-store-phi-mauve.vercel.app"
  }

  return "http://localhost:3000"
}

export async function POST(request: Request) {
  // Rate limit: max 5 requests per 15 minutes per IP
  const { success, resetAt } = rateLimit(request, { key: "forgot-password", limit: 5, windowMs: 15 * 60_000 })
  if (!success) {
    const retryAfter = Math.ceil((resetAt - Date.now()) / 1000)
    return NextResponse.json(
      { error: `Too many requests. Please try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  try {
    const body = await request.json()
    const parsed = forgotSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: "Please provide a valid email address." }, { status: 400 })
    }

    const email = parsed.data.email.toLowerCase()
    const user = await getUserByEmail(email)

    if (!user) {
      return NextResponse.json(
        { error: "Email address not found. Please enter a registered email address." },
        { status: 404 }
      )
    }

    // Generate single-use secure random token
    const plainToken = crypto.randomBytes(32).toString("hex")
    // Store only its SHA-256 hash in the Password Reset sheet
    const tokenHash = crypto.createHash("sha256").update(plainToken).digest("hex")
    const resetId = `rst_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString() // 1 hour
    const now = new Date().toISOString()

    await appendPasswordReset({
      resetId,
      userId: user.userId,
      email: user.email,
      tokenHash,
      expiresAt,
      used: "false",
      createdAt: now,
    })

    await logUserActivity(
      user.userId,
      "PASSWORD_RESET_REQUEST",
      `Password reset link requested for ${user.email}`
    ).catch(() => {})

    const baseUrl = getAppBaseUrl(request)
    const resetUrl = `${baseUrl}/reset-password?token=${plainToken}&email=${encodeURIComponent(user.email)}`

    // Send email via Nodemailer
    await sendPasswordResetEmail({
      to: user.email,
      name: user.fullName,
      resetUrl,
    })

    return NextResponse.json({
      success: true,
      message: `A password reset link has been sent to ${user.email}. Please check your inbox.`,
    })
  } catch (err) {
    console.error("Forgot password error:", err)
    return NextResponse.json({ error: "An unexpected error occurred. Please try again." }, { status: 500 })
  }
}

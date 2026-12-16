import crypto from "crypto"
import { NextResponse } from "next/server"
import { z } from "zod"
import { getAppBaseUrl } from "@/app/api/auth/forgot-password/route"
import { sendPasswordResetEmail } from "@/lib/email"
import { isSameOriginRequest } from "@/lib/pm-auth"
import { rateLimit } from "@/lib/rate-limit"
import { appendPasswordReset, getProductManagerByEmail } from "@/lib/sheets"

const forgotSchema = z.object({
  email: z.string().trim().email("Please enter a valid manager email address."),
})

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 })
  }

  const { success, resetAt } = rateLimit(request, {
    key: "pm-forgot-password",
    limit: 5,
    windowMs: 15 * 60_000,
  })
  if (!success) {
    const retryAfter = Math.ceil((resetAt - Date.now()) / 1000)
    return NextResponse.json(
      { error: `Too many requests. Please try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = forgotSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Please provide a valid email address." },
        { status: 400 }
      )
    }

    const cleanEmail = parsed.data.email.toLowerCase()
    const manager = await getProductManagerByEmail(cleanEmail).catch(() => null)

    // Always return a generic message to avoid leaking manager account existence
    const genericMessage =
      "If an active manager account exists for this email, a password reset link has been sent."

    if (!manager || !manager.isActive) {
      return NextResponse.json({ success: true, message: genericMessage })
    }

    const plainToken = crypto.randomBytes(32).toString("hex")
    const tokenHash = crypto.createHash("sha256").update(plainToken).digest("hex")
    const resetId = `pmrst_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString() // 1 hour
    const now = new Date().toISOString()

    await appendPasswordReset({
      resetId,
      userId: manager.managerId,
      email: manager.email,
      tokenHash,
      expiresAt,
      used: "false",
      createdAt: now,
    })

    const baseUrl = getAppBaseUrl(request)
    const resetUrl = `${baseUrl}/secure-product-login?mode=reset&token=${plainToken}&email=${encodeURIComponent(manager.email)}`

    await sendPasswordResetEmail({
      to: manager.email,
      name: "Portal Manager",
      resetUrl,
    })

    return NextResponse.json({ success: true, message: genericMessage })
  } catch (err) {
    console.error("[PM Forgot Password] Error:", err)
    return NextResponse.json(
      { error: "Unable to process password reset request right now." },
      { status: 500 }
    )
  }
}

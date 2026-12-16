import { NextResponse } from "next/server"
import { z } from "zod"
import { getUserByEmail, upsertEmailVerification } from "@/lib/sheets"
import { rateLimit } from "@/lib/rate-limit"
import { sendRegistrationOtpEmail } from "@/lib/email"
import {
  MAX_OTP_ATTEMPTS,
  OTP_EXPIRY_MS,
  RESEND_COOLDOWN_MS,
  checkEmailDomainMx,
  generateNumericOtp,
  hashEmailOtp,
  maskEmailAddress,
} from "@/lib/email-verification"

const sendOtpSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(254),
})

export async function POST(request: Request) {
  const { success, resetAt } = rateLimit(request, {
    key: "register-verify-email-send",
    limit: 6,
    windowMs: 15 * 60_000,
  })
  if (!success) {
    const retryAfter = Math.ceil((resetAt - Date.now()) / 1000)
    return NextResponse.json(
      { error: `Too many verification requests. Please try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = sendOtpSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Please enter a valid email address." },
        { status: 400 }
      )
    }

    const cleanEmail = parsed.data.email.toLowerCase()

    // 1. Check if already registered
    const existingUser = await getUserByEmail(cleanEmail)
    if (existingUser) {
      return NextResponse.json(
        {
          error: "An account with this email address already exists. Please sign in instead.",
          code: "ALREADY_REGISTERED",
        },
        { status: 409 }
      )
    }

    // 2. Check domain MX / DNS records (pre-check only; OTP still required for ownership)
    const mxCheck = await checkEmailDomainMx(cleanEmail)
    if (!mxCheck.valid) {
      return NextResponse.json(
        { error: mxCheck.reason || "Invalid email domain.", code: "INVALID_DOMAIN" },
        { status: 400 }
      )
    }

    // 3. Generate secure OTP and store HMAC hash (never plaintext)
    const otp = generateNumericOtp()
    const otpHash = hashEmailOtp(cleanEmail, otp)
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS).toISOString()

    const upsertRes = await upsertEmailVerification({
      email: cleanEmail,
      otpHash,
      expiresAt,
      maxAttempts: MAX_OTP_ATTEMPTS,
      cooldownMs: RESEND_COOLDOWN_MS,
    })

    if (!upsertRes.ok) {
      return NextResponse.json(
        {
          error: `Please wait ${upsertRes.retryAfterSeconds}s before requesting a new OTP.`,
          retryAfterSeconds: upsertRes.retryAfterSeconds,
          code: "COOLDOWN",
        },
        { status: 429 }
      )
    }

    // 4. Send OTP via Nodemailer
    const emailRes = await sendRegistrationOtpEmail({
      to: cleanEmail,
      otp,
      expiresInMinutes: Math.round(OTP_EXPIRY_MS / 60_000),
    })

    if (!emailRes.success) {
      return NextResponse.json(
        { error: emailRes.error || "Unable to deliver verification email. Please check the email address." },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      maskedEmail: maskEmailAddress(cleanEmail),
      cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
      expiresInSeconds: Math.round(OTP_EXPIRY_MS / 1000),
    })
  } catch (err) {
    console.error("POST /api/auth/verify-email/send error:", err)
    return NextResponse.json(
      { error: "Failed to send verification OTP. Please try again." },
      { status: 500 }
    )
  }
}

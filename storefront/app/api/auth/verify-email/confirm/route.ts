import { NextResponse } from "next/server"
import { z } from "zod"
import {
  getLatestEmailVerification,
  getUserByEmail,
  updateEmailVerificationRecord,
  withEmailVerificationLock,
} from "@/lib/sheets"
import { rateLimit } from "@/lib/rate-limit"
import {
  REG_VERIFIED_COOKIE_NAME,
  VERIFIED_TOKEN_TTL_MS,
  signVerifiedEmailToken,
  verifyEmailOtpHash,
} from "@/lib/email-verification"

const confirmSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(254),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit verification code."),
})

export async function POST(request: Request) {
  const { success, resetAt } = rateLimit(request, {
    key: "register-verify-email-confirm",
    limit: 12,
    windowMs: 15 * 60_000,
  })
  if (!success) {
    const retryAfter = Math.ceil((resetAt - Date.now()) / 1000)
    return NextResponse.json(
      { error: `Too many verification attempts. Please try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = confirmSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid verification input." },
        { status: 400 }
      )
    }

    const cleanEmail = parsed.data.email.toLowerCase()
    const otp = parsed.data.otp

    const existingUser = await getUserByEmail(cleanEmail)
    if (existingUser) {
      return NextResponse.json(
        { error: "An account with this email address already exists.", code: "ALREADY_REGISTERED" },
        { status: 409 }
      )
    }

    const result = await withEmailVerificationLock(async () => {
      const record = await getLatestEmailVerification(cleanEmail)
      if (!record || record.status === "Consumed") {
        return {
          ok: false as const,
          status: 400,
          code: "NO_ACTIVE_OTP",
          error: "No active verification code found. Please request a new OTP.",
        }
      }

      if (record.status === "Expired" || Date.now() > new Date(record.expiresAt).getTime()) {
        if (record.status !== "Expired") {
          await updateEmailVerificationRecord(record.verificationId, { status: "Expired" })
        }
        return {
          ok: false as const,
          status: 400,
          code: "OTP_EXPIRED",
          error: "OTP has expired. Please request a new verification code.",
        }
      }

      if (record.attempts >= record.maxAttempts) {
        return {
          ok: false as const,
          status: 429,
          code: "MAX_ATTEMPTS",
          error: "Maximum OTP attempts exceeded. Please request a new verification code.",
        }
      }

      const isMatch = verifyEmailOtpHash(cleanEmail, otp, record.otpHash)
      if (!isMatch) {
        const nextAttempts = record.attempts + 1
        await updateEmailVerificationRecord(record.verificationId, {
          attempts: nextAttempts,
        })
        const remaining = Math.max(0, record.maxAttempts - nextAttempts)
        return {
          ok: false as const,
          status: 400,
          code: "INVALID_OTP",
          error:
            remaining > 0
              ? `Invalid OTP. ${remaining} attempt(s) remaining.`
              : "Invalid OTP. Maximum attempts reached. Please request a new OTP.",
        }
      }

      const now = new Date().toISOString()
      await updateEmailVerificationRecord(record.verificationId, {
        status: "Verified",
        verifiedAt: now,
      })

      const token = signVerifiedEmailToken({
        verificationId: record.verificationId,
        email: cleanEmail,
        exp: Date.now() + VERIFIED_TOKEN_TTL_MS,
      })

      return { ok: true as const, token, verificationId: record.verificationId }
    })

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, code: result.code },
        { status: result.status }
      )
    }

    const res = NextResponse.json({
      success: true,
      verifiedEmail: cleanEmail,
      verificationToken: result.token,
    })

    res.cookies.set(REG_VERIFIED_COOKIE_NAME, result.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.round(VERIFIED_TOKEN_TTL_MS / 1000),
    })

    return res
  } catch (err) {
    console.error("POST /api/auth/verify-email/confirm error:", err)
    return NextResponse.json(
      { error: "Failed to verify OTP. Please try again." },
      { status: 500 }
    )
  }
}

import crypto from "crypto"
import bcrypt from "bcryptjs"
import { NextResponse } from "next/server"
import { z } from "zod"
import { isSameOriginRequest } from "@/lib/pm-auth"
import { rateLimit } from "@/lib/rate-limit"
import {
  getPasswordResetByTokenHash,
  getProductManagerByEmail,
  markPasswordResetAsUsed,
  updateProductManager,
} from "@/lib/sheets"

const resetSchema = z
  .object({
    email: z.string().trim().email().optional(),
    token: z.string().min(10, "Invalid or missing reset token."),
    password: z.string().min(8, "Password must be at least 8 characters.").max(128),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  })

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 })
  }

  const { success, resetAt } = rateLimit(request, {
    key: "pm-reset-password",
    limit: 5,
    windowMs: 15 * 60_000,
  })
  if (!success) {
    const retryAfter = Math.ceil((resetAt - Date.now()) / 1000)
    return NextResponse.json(
      { error: `Too many attempts. Please try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = resetSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      )
    }

    const { email, token, password } = parsed.data
    const cleanEmail = email ? email.toLowerCase() : undefined
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex")
    const resetRecord = await getPasswordResetByTokenHash(tokenHash, cleanEmail)

    if (!resetRecord) {
      return NextResponse.json(
        { error: "Password reset link is invalid or has expired." },
        { status: 400 }
      )
    }

    if (resetRecord.used === "true") {
      return NextResponse.json(
        { error: "This password reset link has already been used." },
        { status: 400 }
      )
    }

    if (new Date(resetRecord.expiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "This password reset link has expired. Please request a new one." },
        { status: 400 }
      )
    }

    const manager = await getProductManagerByEmail(resetRecord.email)
    if (!manager || !manager.isActive || manager.managerId !== resetRecord.userId) {
      return NextResponse.json(
        { error: "Manager account not found or disabled." },
        { status: 404 }
      )
    }

    const passwordHash = await bcrypt.hash(password, 10)
    await updateProductManager(manager.managerId, {
      passwordHash,
      tokenVersion: (manager.tokenVersion || 1) + 1,
    })

    await markPasswordResetAsUsed(resetRecord.resetId)

    return NextResponse.json({
      success: true,
      message: "Your password has been updated. You can now sign in with your new password.",
    })
  } catch (err) {
    console.error("[PM Reset Password] Error:", err)
    return NextResponse.json(
      { error: "Unable to reset password right now. Please try again." },
      { status: 500 }
    )
  }
}

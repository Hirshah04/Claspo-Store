import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { z } from "zod"
import bcrypt from "bcryptjs"
import {
  getUserByEmail,
  getUserByUsername,
  appendUser,
  logUserActivity,
  getLatestEmailVerification,
  updateEmailVerificationRecord,
  withEmailVerificationLock,
} from "@/lib/sheets"
import { rateLimit } from "@/lib/rate-limit"
import {
  REG_VERIFIED_COOKIE_NAME,
  verifySignedEmailToken,
} from "@/lib/email-verification"

const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters").max(100),
  phoneNumber: z.string().trim().max(20).optional().default(""),
  email: z.string().trim().email("Please enter a valid email address").max(254),
  verificationToken: z.string().trim().optional(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
  confirmPassword: z.string(),
  terms: z.boolean().refine((val) => val === true, "You must agree to the Terms and Conditions"),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
})

export async function POST(request: Request) {
  // Rate limit: max 10 registrations per 15 minutes per IP
  const { success, resetAt } = rateLimit(request, { key: "customer-register", limit: 10, windowMs: 15 * 60_000 })
  if (!success) {
    const retryAfter = Math.ceil((resetAt - Date.now()) / 1000)
    return NextResponse.json(
      { error: `Too many registration attempts. Please try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  try {
    const body = await request.json()
    const parsed = registerSchema.safeParse(body)
    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || "Invalid input data"
      return NextResponse.json({ error: firstError }, { status: 400 })
    }

    const { fullName, phoneNumber, email, password, verificationToken: bodyToken } = parsed.data
    const cleanEmail = email.toLowerCase()

    // 0. Server-side email OTP verification check (cannot be bypassed by frontend)
    const cookieStore = await cookies()
    const cookieToken = cookieStore.get(REG_VERIFIED_COOKIE_NAME)?.value
    const tokenToVerify = bodyToken || cookieToken || ""
    const verifiedPayload = verifySignedEmailToken(tokenToVerify)

    if (!verifiedPayload || verifiedPayload.email !== cleanEmail) {
      return NextResponse.json(
        { error: "Please verify your email address with an OTP before registering." },
        { status: 400 }
      )
    }

    const verificationValid = await withEmailVerificationLock(async () => {
      const record = await getLatestEmailVerification(cleanEmail)
      if (
        !record ||
        record.verificationId !== verifiedPayload.verificationId ||
        record.status !== "Verified"
      ) {
        return false
      }
      if (Date.now() > new Date(record.expiresAt).getTime() + 20 * 60_000) {
        await updateEmailVerificationRecord(record.verificationId, { status: "Expired" })
        return false
      }
      return true
    })

    if (!verificationValid) {
      return NextResponse.json(
        { error: "Your email verification session has expired or was already used. Please verify your email again." },
        { status: 400 }
      )
    }

    // 1. Check duplicate email
    const existingEmail = await getUserByEmail(cleanEmail)
    if (existingEmail) {
      return NextResponse.json({ error: "An account with this email address already exists" }, { status: 409 })
    }

    // 2. Generate a unique internal handle for the sheet's username column
    const baseHandle = (fullName || cleanEmail.split("@")[0] || "user")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 18) || "user"
    let internalUsername = baseHandle
    const existingHandle = await getUserByUsername(internalUsername)
    if (existingHandle) {
      internalUsername = `${baseHandle}_${Math.random().toString(36).substring(2, 6)}`
    }

    // 3. Hash password using bcrypt
    const passwordHash = await bcrypt.hash(password, 10)
    const userId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
    const now = new Date().toISOString()

    // 4. Save customer details to Users sheet
    const created = await appendUser({
      userId,
      fullName,
      username: internalUsername,
      phoneNumber: phoneNumber || "",
      email: cleanEmail,
      passwordHash,
      provider: "credentials",
      profileImage: "",
      emailVerified: now,
      createdAt: now,
      updatedAt: now,
    })

    await withEmailVerificationLock(() =>
      updateEmailVerificationRecord(verifiedPayload.verificationId, { status: "Consumed" })
    ).catch(() => {})

    // 5. Log activity
    await logUserActivity(
      userId,
      "USER_REGISTER",
      `Customer registered with verified email ${cleanEmail}`
    ).catch(() => {})

    const res = NextResponse.json({
      success: true,
      message: "Account created successfully",
      user: {
        id: created.userId,
        email: created.email,
        name: created.fullName,
        username: created.username,
      },
    })
    res.cookies.delete(REG_VERIFIED_COOKIE_NAME)
    return res
  } catch (err) {
    console.error("Registration error:", err)
    return NextResponse.json({ error: "Registration failed. Please try again." }, { status: 500 })
  }
}

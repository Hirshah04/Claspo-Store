import { NextResponse } from "next/server"
import { z } from "zod"
import { getUserByEmail } from "@/lib/sheets"
import { rateLimit } from "@/lib/rate-limit"

const loginCheckSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(254),
})

export async function POST(request: Request) {
  const { success, resetAt } = rateLimit(request, {
    key: "customer-login-check",
    limit: 20,
    windowMs: 15 * 60_000,
  })
  if (!success) {
    const retryAfter = Math.ceil((resetAt - Date.now()) / 1000)
    return NextResponse.json(
      { error: `Too many login attempts. Please try again in ${retryAfter}s.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = loginCheckSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Please enter a valid email address." },
        { status: 400 }
      )
    }

    const cleanEmail = parsed.data.email.toLowerCase()
    const user = await getUserByEmail(cleanEmail)
    if (!user) {
      return NextResponse.json(
        {
          exists: false,
          error: "No account found with this email address. Please register to create a CLASPO account.",
        },
        { status: 404 }
      )
    }

    return NextResponse.json({
      exists: true,
      provider: user.provider,
    })
  } catch (err) {
    console.error("POST /api/auth/login-check error:", err)
    return NextResponse.json(
      { error: "Unable to verify account right now. Please try again." },
      { status: 500 }
    )
  }
}

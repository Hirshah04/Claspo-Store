import { NextResponse } from "next/server"
import { getServerSession } from "next-auth/next"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { getUserByEmail, logUserActivity, getUserActivities } from "@/lib/sheets"
import { rateLimit } from "@/lib/rate-limit"

// Whitelist of allowed business activities that can be logged to Google Sheets
const ALLOWED_BUSINESS_ACTIVITIES = [
  "CART_ADD",
  "CART_REMOVE",
  "WISHLIST_ADD",
  "WISHLIST_REMOVE",
  "CHECKOUT_INITIATED",
  "ORDER_PLACED",
  "ORDER_CANCELLED",
  "ORDER_DELIVERED",
  "REVIEW_SUBMITTED",
  "USER_REGISTER",
  "USER_LOGIN",
  "PROFILE_UPDATE",
] as const

const logActivitySchema = z.object({
  activityType: z.enum(ALLOWED_BUSINESS_ACTIVITIES, {
    message: "Invalid activity type. Ordinary browsing activities must not be sent to the server.",
  }),
  description: z.string().trim().min(1).max(500),
  productId: z.string().trim().max(100).optional(),
  productName: z.string().trim().max(200).optional(),
  orderId: z.string().trim().max(100).optional(),
  idempotencyKey: z.string().trim().max(128).optional(),
})

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const user = await getUserByEmail(session.user.email.toLowerCase())
    if (!user) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 })
    }

    const activities = await getUserActivities(user.userId)
    return NextResponse.json({ success: true, activities })
  } catch (err: any) {
    console.error("GET /api/activity error:", err)
    return NextResponse.json({ error: "Failed to retrieve user activities" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  // Rate limiting: 60 activity requests per minute per IP
  const { success, resetAt } = rateLimit(request, {
    key: "customer-business-activity",
    limit: 60,
    windowMs: 60_000,
  })
  if (!success) {
    return NextResponse.json(
      { error: "Too many activity requests" },
      { status: 429, headers: { "Retry-After": String(Math.ceil((resetAt - Date.now()) / 1000)) } }
    )
  }

  try {
    // 1. Authenticate server-side session (never trust client-supplied customer ID)
    const session = await getServerSession(authOptions)
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "Unauthorized. Business activity logging requires authentication." },
        { status: 401 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const parsed = logActivitySchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid activity payload" },
        { status: 400 }
      )
    }

    const { activityType, description, productId, productName, orderId, idempotencyKey } = parsed.data

    // 2. Resolve verified customer ID strictly from authenticated session
    const user = await getUserByEmail(session.user.email.toLowerCase())
    const verifiedUserId = user?.userId || (session.user as any)?.id
    if (!verifiedUserId) {
      return NextResponse.json({ error: "Customer record not found" }, { status: 404 })
    }

    // 3. Build descriptive summary without exposing sensitive payment info
    let finalDescription = description
    if (productId || productName) {
      const pLabel = productName || productId
      if (!finalDescription.includes(pLabel!)) {
        finalDescription = `${finalDescription} (${pLabel})`
      }
    }
    if (orderId && !finalDescription.includes(orderId)) {
      finalDescription = `${finalDescription} [Order: ${orderId}]`
    }

    // 4. Log to Google Sheets (and in-memory buffer) with duplicate suppression
    const record = await logUserActivity(verifiedUserId, activityType, finalDescription, idempotencyKey)

    return NextResponse.json({
      success: true,
      activityId: record.activityId,
      activityType: record.activityType,
      createdAt: record.createdAt,
    })
  } catch (err: any) {
    console.error("POST /api/activity error:", err)
    return NextResponse.json({ error: "Failed to record business activity" }, { status: 500 })
  }
}

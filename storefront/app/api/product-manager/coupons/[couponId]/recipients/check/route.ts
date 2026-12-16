import { NextResponse } from "next/server"
import { z } from "zod"
import { getProductManagerSession } from "@/lib/pm-auth"
import { getAllUsers, getCouponById, getCouponRecipients } from "@/lib/sheets"

const checkSchema = z.object({
  rawEmails: z.string().trim().min(1, "Please enter at least one email address."),
})

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(
  request: Request,
  { params }: { params: Promise<{ couponId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const { couponId } = await params
    const body = await request.json().catch(() => ({}))
    const parsed = checkSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      )
    }

    const coupon = await getCouponById(couponId)
    if (!coupon) {
      return NextResponse.json({ error: "Coupon not found" }, { status: 404 })
    }

    const tokens = parsed.data.rawEmails
      .split(/[\n,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)

    const uniqueTokens = Array.from(new Set(tokens))
    const duplicatesRemoved = tokens.length - uniqueTokens.length

    const [users, existingRecipients] = await Promise.all([
      getAllUsers(),
      getCouponRecipients({ couponId }),
    ])

    const registeredEmailSet = new Set(users.map((u) => u.email.trim().toLowerCase()))
    const invitedEmailSet = new Set(
      existingRecipients.map((r) => r.customerEmail.trim().toLowerCase())
    )

    const validRegistered: string[] = []
    const unregistered: string[] = []
    const invalidFormat: string[] = []
    const alreadyInvited: string[] = []

    for (const email of uniqueTokens) {
      if (!EMAIL_REGEX.test(email)) {
        invalidFormat.push(email)
      } else if (invitedEmailSet.has(email)) {
        alreadyInvited.push(email)
      } else if (!registeredEmailSet.has(email)) {
        unregistered.push(email)
      } else {
        validRegistered.push(email)
      }
    }

    return NextResponse.json({
      validRegistered,
      unregistered,
      invalidFormat,
      alreadyInvited,
      duplicatesRemoved,
      currentInvitedCount: existingRecipients.length,
      maxRecipients: coupon.maxRecipients,
    })
  } catch (err) {
    console.error("[PM] POST /recipients/check error:", err)
    return NextResponse.json({ error: "Failed to validate recipient emails" }, { status: 500 })
  }
}

import { NextResponse } from "next/server"
import { z } from "zod"
import { getProductManagerSession } from "@/lib/pm-auth"
import {
  addCouponRecipients,
  getAllUsers,
  getCouponById,
  getCouponRecipients,
  removeCouponRecipient,
  withCouponLock,
} from "@/lib/sheets"
import { PROVIDER_MAX_COUPON_RECIPIENTS } from "@/lib/coupons"

const addRecipientsSchema = z.object({
  emails: z.array(z.string().trim().email()).min(1, "Please provide at least one valid email."),
})

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ couponId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const { couponId } = await params
    const [coupon, recipients] = await Promise.all([
      getCouponById(couponId),
      getCouponRecipients({ couponId }),
    ])

    if (!coupon) {
      return NextResponse.json({ error: "Coupon not found" }, { status: 404 })
    }

    return NextResponse.json({
      recipients,
      maxRecipients: coupon.maxRecipients,
      providerLimit: PROVIDER_MAX_COUPON_RECIPIENTS,
      stats: {
        totalInvited: recipients.length,
        emailsSent: recipients.filter((r) => r.emailStatus === "Sent").length,
        emailsFailed: recipients.filter((r) => r.emailStatus === "Failed").length,
        emailsPending: recipients.filter((r) => r.emailStatus === "Pending").length,
        couponsRedeemed: recipients.filter((r) => r.redemptionStatus === "Redeemed").length,
        couponsUnused: recipients.filter((r) => r.redemptionStatus !== "Redeemed").length,
      },
    })
  } catch (err) {
    console.error("[PM] GET /recipients error:", err)
    return NextResponse.json({ error: "Failed to load recipients" }, { status: 500 })
  }
}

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
    const parsed = addRecipientsSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid recipient emails" },
        { status: 400 }
      )
    }

    const result = await withCouponLock(async () => {
      const coupon = await getCouponById(couponId)
      if (!coupon) {
        return { error: "Coupon not found", status: 404 as const }
      }
      if (coupon.distributionType !== "Personal") {
        return { error: "Recipients can only be added to Personal coupons.", status: 400 as const }
      }

      const [users, existingRecipients] = await Promise.all([
        getAllUsers(),
        getCouponRecipients({ couponId }),
      ])
      const registeredSet = new Set(users.map((u) => u.email.trim().toLowerCase()))
      const existingSet = new Set(
        existingRecipients.map((r) => r.customerEmail.trim().toLowerCase())
      )

      const uniqueInput = Array.from(
        new Set(parsed.data.emails.map((e) => e.trim().toLowerCase()))
      )

      const unregistered = uniqueInput.filter((e) => !registeredSet.has(e))
      if (unregistered.length > 0) {
        return {
          error: `Unregistered email(s) cannot be invited: ${unregistered.join(", ")}`,
          status: 400 as const,
        }
      }

      const newEmails = uniqueInput.filter((e) => !existingSet.has(e))
      const effectiveLimit = Math.min(coupon.maxRecipients, PROVIDER_MAX_COUPON_RECIPIENTS)
      if (existingRecipients.length + newEmails.length > effectiveLimit) {
        const remaining = Math.max(0, effectiveLimit - existingRecipients.length)
        return {
          error: `Recipient limit reached (${effectiveLimit} max). You can add ${remaining} more recipient(s).`,
          status: 400 as const,
        }
      }

      const added = await addCouponRecipients({
        couponId: coupon.couponId,
        couponCode: coupon.couponCode,
        emails: newEmails,
      })

      return { added, status: 201 as const }
    })

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({ success: true, added: result.added }, { status: 201 })
  } catch (err) {
    console.error("[PM] POST /recipients error:", err)
    return NextResponse.json({ error: "Failed to add recipients" }, { status: 500 })
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ couponId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const { couponId } = await params
    const { searchParams } = new URL(request.url)
    const recipientId = searchParams.get("recipientId")?.trim()
    if (!recipientId) {
      return NextResponse.json({ error: "recipientId is required" }, { status: 400 })
    }

    const res = await withCouponLock(() => removeCouponRecipient(couponId, recipientId))
    if (!res.ok) {
      return NextResponse.json({ error: res.error || "Failed to remove recipient" }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error("[PM] DELETE /recipients error:", err)
    return NextResponse.json({ error: "Failed to remove recipient" }, { status: 500 })
  }
}

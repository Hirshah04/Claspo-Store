import { NextResponse } from "next/server"
import { z } from "zod"
import { getProductManagerSession } from "@/lib/pm-auth"
import {
  getAllUsers,
  getCouponById,
  getCouponRecipients,
  updateCouponRecipientEmailStatus,
} from "@/lib/sheets"
import { formatIstDisplay } from "@/lib/coupons"
import { sendPersonalCouponEmail } from "@/lib/email"

const sendSchema = z.object({
  mode: z.enum(["pending", "retry_failed"]).optional().default("pending"),
  recipientIds: z.array(z.string().trim()).optional(),
})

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
    const parsed = sendSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid send request" }, { status: 400 })
    }

    const [coupon, recipients, users] = await Promise.all([
      getCouponById(couponId),
      getCouponRecipients({ couponId }),
      getAllUsers(),
    ])

    if (!coupon) {
      return NextResponse.json({ error: "Coupon not found" }, { status: 404 })
    }

    if (coupon.distributionType !== "Personal") {
      return NextResponse.json(
        { error: "Emails can only be sent for Personal coupons." },
        { status: 400 }
      )
    }

    const targetStatus = parsed.data.mode === "retry_failed" ? "Failed" : "Pending"
    const idFilter = parsed.data.recipientIds ? new Set(parsed.data.recipientIds) : null

    const targets = recipients.filter(
      (r) =>
        r.emailStatus === targetStatus &&
        (!idFilter || idFilter.has(r.recipientId))
    )

    if (targets.length === 0) {
      return NextResponse.json({
        success: true,
        sentCount: 0,
        failedCount: 0,
        results: [],
        message:
          targetStatus === "Failed"
            ? "No failed email invitations to retry."
            : "No pending recipients to send to.",
      })
    }

    const nameByEmail = new Map(
      users.map((u) => [u.email.trim().toLowerCase(), u.fullName || ""])
    )
    const validFromDisplay = formatIstDisplay(coupon.validFrom)
    const validTillDisplay = formatIstDisplay(coupon.validTill)

    const results: Array<{
      recipientId: string
      customerEmail: string
      status: "Sent" | "Failed"
      error?: string
    }> = []

    let sentCount = 0
    let failedCount = 0

    for (const recipient of targets) {
      const emailRes = await sendPersonalCouponEmail({
        to: recipient.customerEmail,
        customerName: nameByEmail.get(recipient.customerEmail.toLowerCase()),
        couponCode: coupon.couponCode,
        discountPercentage: coupon.discountPercentage,
        validFromDisplay,
        validTillDisplay,
        bannerImageUrl: coupon.bannerImageUrl || undefined,
      })

      if (emailRes.success) {
        const sentAt = new Date().toISOString()
        await updateCouponRecipientEmailStatus(recipient.recipientId, "Sent", sentAt)
        sentCount += 1
        results.push({
          recipientId: recipient.recipientId,
          customerEmail: recipient.customerEmail,
          status: "Sent",
        })
      } else {
        await updateCouponRecipientEmailStatus(recipient.recipientId, "Failed")
        failedCount += 1
        results.push({
          recipientId: recipient.recipientId,
          customerEmail: recipient.customerEmail,
          status: "Failed",
          error: emailRes.error,
        })
      }
    }

    return NextResponse.json({
      success: true,
      sentCount,
      failedCount,
      results,
    })
  } catch (err) {
    console.error("[PM] POST /send error:", err)
    return NextResponse.json({ error: "Failed to send coupon invitations" }, { status: 500 })
  }
}

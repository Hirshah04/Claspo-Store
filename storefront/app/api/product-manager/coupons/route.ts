import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { getProductManagerSession } from "@/lib/pm-auth"
import {
  createCoupon,
  getAllCoupons,
  getCouponRecipients,
  getCouponRedemptions,
  withCouponLock,
} from "@/lib/sheets"
import {
  DEFAULT_MAX_COUPON_RECIPIENTS,
  PROVIDER_MAX_COUPON_RECIPIENTS,
  generateCouponCode,
  getCouponStatus,
  isValidCouponCodeFormat,
  istDateTimeToIso,
  normalizeCouponCode,
} from "@/lib/coupons"

const createCouponSchema = z.object({
  couponCode: z.string().trim().optional(),
  distributionType: z.enum(["Public", "Personal"]).optional().default("Public"),
  maxRecipients: z.coerce
    .number()
    .int()
    .min(1, "Recipient limit must be at least 1.")
    .max(PROVIDER_MAX_COUPON_RECIPIENTS, `Recipient limit cannot exceed provider limit (${PROVIDER_MAX_COUPON_RECIPIENTS}).`)
    .optional()
    .default(DEFAULT_MAX_COUPON_RECIPIENTS),
  discountPercentage: z.coerce
    .number()
    .gt(0, "Discount percentage must be greater than 0.")
    .max(100, "Discount percentage cannot exceed 100."),
  validFromDate: z.string().trim().min(1, "Valid From date is required."),
  validFromTime: z.string().trim().min(1, "Valid From time is required."),
  validTillDate: z.string().trim().min(1, "Valid Till date is required."),
  validTillTime: z.string().trim().min(1, "Valid Till time is required."),
  bannerImageUrl: z.string().trim().optional().default(""),
  bannerImagePublicId: z.string().trim().optional().default(""),
  isPublished: z.boolean().optional().default(false),
  isEnabled: z.boolean().optional().default(true),
})

export async function GET() {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const [coupons, redemptions, recipients] = await Promise.all([
      getAllCoupons(),
      getCouponRedemptions(),
      getCouponRecipients(),
    ])

    const usedCounts = new Map<string, number>()
    for (const r of redemptions) {
      if (r.redemptionStatus === "Used") {
        usedCounts.set(r.couponId, (usedCounts.get(r.couponId) || 0) + 1)
      }
    }

    const recipientStats = new Map<
      string,
      {
        totalInvited: number
        emailsSent: number
        emailsFailed: number
        emailsPending: number
        couponsRedeemed: number
        couponsUnused: number
      }
    >()

    for (const rec of recipients) {
      const stats = recipientStats.get(rec.couponId) || {
        totalInvited: 0,
        emailsSent: 0,
        emailsFailed: 0,
        emailsPending: 0,
        couponsRedeemed: 0,
        couponsUnused: 0,
      }
      stats.totalInvited += 1
      if (rec.emailStatus === "Sent") stats.emailsSent += 1
      else if (rec.emailStatus === "Failed") stats.emailsFailed += 1
      else stats.emailsPending += 1

      if (rec.redemptionStatus === "Redeemed") stats.couponsRedeemed += 1
      else stats.couponsUnused += 1

      recipientStats.set(rec.couponId, stats)
    }

    const nowMs = Date.now()
    const enriched = coupons
      .map((c) => {
        const stats = recipientStats.get(c.couponId) || {
          totalInvited: 0,
          emailsSent: 0,
          emailsFailed: 0,
          emailsPending: 0,
          couponsRedeemed: 0,
          couponsUnused: 0,
        }
        return {
          ...c,
          status: getCouponStatus(c, nowMs),
          usedCount: usedCounts.get(c.couponId) || 0,
          ...stats,
        }
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      )

    return NextResponse.json({
      coupons: enriched,
      providerMaxRecipients: PROVIDER_MAX_COUPON_RECIPIENTS,
    })
  } catch (err) {
    console.error("[PM] GET /api/product-manager/coupons:", err)
    return NextResponse.json({ error: "Failed to load coupons" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = createCouponSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid coupon data" },
        { status: 400 }
      )
    }

    const data = parsed.data
    const validFrom = istDateTimeToIso(data.validFromDate, data.validFromTime)
    const validTill = istDateTimeToIso(data.validTillDate, data.validTillTime)

    if (!validFrom || !validTill) {
      return NextResponse.json(
        { error: "Please provide valid start and expiry dates and times." },
        { status: 400 }
      )
    }

    if (new Date(validTill).getTime() <= new Date(validFrom).getTime()) {
      return NextResponse.json(
        { error: "Expiry date and time must be later than the starting date and time." },
        { status: 400 }
      )
    }

    if (data.distributionType === "Public" && data.isPublished && !data.bannerImageUrl) {
      return NextResponse.json(
        { error: "Please upload a coupon banner image before publishing a Public coupon." },
        { status: 400 }
      )
    }

    const created = await withCouponLock(async () => {
      const existing = await getAllCoupons()
      const existingCodes = new Set(existing.map((c) => c.couponCode.toUpperCase()))

      let finalCode = data.couponCode ? normalizeCouponCode(data.couponCode) : ""
      if (finalCode) {
        if (!isValidCouponCodeFormat(finalCode)) {
          throw new Error("Coupon code must contain exactly 9 alphanumeric characters (A-Z, 0-9).")
        }
        if (existingCodes.has(finalCode)) {
          throw new Error("A coupon with this code already exists. Please regenerate a new code.")
        }
      } else {
        for (let attempt = 0; attempt < 20; attempt++) {
          const candidate = generateCouponCode()
          if (!existingCodes.has(candidate)) {
            finalCode = candidate
            break
          }
        }
        if (!finalCode) {
          throw new Error("Unable to generate a unique coupon code. Please try again.")
        }
      }

      return createCoupon({
        couponId: `CPN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        couponCode: finalCode,
        distributionType: data.distributionType,
        maxRecipients: data.maxRecipients,
        discountPercentage: Math.round(data.discountPercentage * 100) / 100,
        validFrom,
        validTill,
        bannerImageUrl: data.bannerImageUrl,
        bannerImagePublicId: data.bannerImagePublicId,
        isPublished: data.isPublished,
        isEnabled: data.isEnabled,
      })
    })

    revalidatePath("/")
    return NextResponse.json(
      {
        success: true,
        coupon: {
          ...created,
          status: getCouponStatus(created),
          usedCount: 0,
        },
      },
      { status: 201 }
    )
  } catch (err: any) {
    console.error("[PM] POST /api/product-manager/coupons:", err)
    const msg = err?.message || "Failed to create coupon"
    const status = msg.includes("already exists") || msg.includes("9 alphanumeric") ? 400 : 500
    return NextResponse.json({ error: msg }, { status })
  }
}

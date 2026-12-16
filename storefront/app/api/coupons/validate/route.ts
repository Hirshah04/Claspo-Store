import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { getCouponByCode, getCouponRecipients, getCouponRedemptions } from "@/lib/sheets"
import {
  calculateCouponDiscount,
  normalizeCouponCode,
  validateCouponForCustomer,
} from "@/lib/coupons"

const validateSchema = z.object({
  couponCode: z.string().trim().min(1, "Please enter a coupon code."),
  subtotal: z.number().min(0).optional().default(0),
})

export async function POST(request: Request) {
  try {
    const authSession = await getServerSession(authOptions)
    if (!authSession?.user?.email) {
      return NextResponse.json(
        { valid: false, error: "Please log in to apply a coupon code." },
        { status: 401 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const parsed = validateSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { valid: false, error: parsed.error.issues[0]?.message || "Invalid coupon code." },
        { status: 400 }
      )
    }

    const code = normalizeCouponCode(parsed.data.couponCode)
    const verifiedEmail = authSession.user.email.toLowerCase()

    const coupon = await getCouponByCode(code)
    const [redemptions, recipients] = coupon
      ? await Promise.all([
          getCouponRedemptions({
            couponId: coupon.couponId,
            customerEmail: verifiedEmail,
          }),
          coupon.distributionType === "Personal"
            ? getCouponRecipients({
                couponId: coupon.couponId,
                customerEmail: verifiedEmail,
              })
            : Promise.resolve([]),
        ])
      : [[], []]

    const validation = validateCouponForCustomer({
      coupon,
      customerEmail: verifiedEmail,
      redemptions,
      recipients,
    })

    if (!validation.valid) {
      return NextResponse.json(
        { valid: false, error: validation.error, code: validation.code },
        { status: 400 }
      )
    }

    const { discountAmount, discountedSubtotal } = calculateCouponDiscount(
      parsed.data.subtotal,
      validation.coupon.discountPercentage
    )

    return NextResponse.json({
      valid: true,
      couponCode: validation.coupon.couponCode,
      discountPercentage: validation.coupon.discountPercentage,
      discountAmount,
      discountedSubtotal,
      validTill: validation.coupon.validTill,
    })
  } catch (err) {
    console.error("POST /api/coupons/validate error:", err)
    return NextResponse.json(
      { valid: false, error: "Unable to validate coupon right now. Please try again." },
      { status: 500 }
    )
  }
}

import { NextResponse } from "next/server"
import { getAllCoupons } from "@/lib/sheets"
import { selectActivePublishedCoupon } from "@/lib/coupons"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const coupons = await getAllCoupons()
    const active = selectActivePublishedCoupon(coupons)

    if (!active) {
      return NextResponse.json(
        { coupon: null },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      )
    }

    return NextResponse.json(
      {
        coupon: {
          couponId: active.couponId,
          couponCode: active.couponCode,
          discountPercentage: active.discountPercentage,
          validFrom: active.validFrom,
          validTill: active.validTill,
          bannerImageUrl: active.bannerImageUrl,
        },
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    )
  } catch (err) {
    console.error("GET /api/coupons/active error:", err)
    return NextResponse.json(
      { coupon: null },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    )
  }
}

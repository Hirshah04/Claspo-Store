import { NextResponse } from "next/server"
import { getProductManagerSession } from "@/lib/pm-auth"
import { getAllCoupons } from "@/lib/sheets"
import { generateCouponCode } from "@/lib/coupons"

export async function GET() {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const existing = await getAllCoupons()
    const existingCodes = new Set(existing.map((c) => c.couponCode.toUpperCase()))

    for (let attempt = 0; attempt < 25; attempt++) {
      const candidate = generateCouponCode()
      if (!existingCodes.has(candidate)) {
        return NextResponse.json({ couponCode: candidate })
      }
    }

    return NextResponse.json(
      { error: "Unable to generate a unique coupon code. Please try again." },
      { status: 500 }
    )
  } catch (err) {
    console.error("[PM] GET /api/product-manager/coupons/generate-code:", err)
    return NextResponse.json({ error: "Failed to generate coupon code" }, { status: 500 })
  }
}

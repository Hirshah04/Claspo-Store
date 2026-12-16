/**
 * @file app/api/product-manager/orders/processing-count/route.ts
 * @description Protected API route returning the count of Accepted orders
 * waiting to be processed for packing.
 */

import { NextResponse } from "next/server"
import { requirePMSession } from "@/lib/pm-auth"
import { getOrderStatusCountsFromSheet } from "@/lib/sheets"

export const dynamic = "force-dynamic"

export async function GET() {
  const { errorResponse } = await requirePMSession([
    "order_status_manager",
    "return_cancel_manager",
    "refund_manager",
  ])
  if (errorResponse) return errorResponse

  try {
    const counts = await getOrderStatusCountsFromSheet()
    const count = counts["Accepted"] ?? 0

    return NextResponse.json(
      { success: true, count },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err) {
    console.error("Failed to fetch pending order processing count:", err)
    return NextResponse.json(
      { error: "Failed to fetch order processing count" },
      { status: 500 }
    )
  }
}

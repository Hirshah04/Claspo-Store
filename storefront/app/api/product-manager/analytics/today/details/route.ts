import { NextResponse } from "next/server"
import { getProductManagerSession } from "@/lib/pm-auth"
import { getTodayAnalyticsDetails, type AnalyticsMetricKey } from "@/lib/sheets"

export const dynamic = "force-dynamic"

const VALID_METRICS = new Set<AnalyticsMetricKey>([
  "totalOrders",
  "successfulPayments",
  "pendingOrders",
  "cancelledOrders",
  "revenue",
  "wishlistActivity",
  "cartActivity",
])

export async function GET(request: Request) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const metric = (searchParams.get("metric") || "").trim() as AnalyticsMetricKey
    if (!VALID_METRICS.has(metric)) {
      return NextResponse.json({ error: "Invalid analytics metric" }, { status: 400 })
    }

    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1)
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "10", 10) || 10))
    const forceRefresh = searchParams.get("refresh") === "1"

    const details = await getTodayAnalyticsDetails(metric, page, limit, forceRefresh)
    return NextResponse.json({
      success: true,
      details,
    })
  } catch (err) {
    console.error("GET /api/product-manager/analytics/today/details error:", err)
    return NextResponse.json(
      { error: "Failed to load analytics details" },
      { status: 500 }
    )
  }
}

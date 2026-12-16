import { NextResponse } from "next/server"
import { getProductManagerSession } from "@/lib/pm-auth"
import { getTodayBusinessAnalytics } from "@/lib/sheets"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const forceRefresh = searchParams.get("refresh") === "1"
    const analytics = await getTodayBusinessAnalytics(forceRefresh)

    return NextResponse.json({
      success: true,
      analytics,
    })
  } catch (err) {
    console.error("GET /api/product-manager/analytics/today error:", err)
    return NextResponse.json(
      { error: "Failed to load today's business analytics" },
      { status: 500 }
    )
  }
}

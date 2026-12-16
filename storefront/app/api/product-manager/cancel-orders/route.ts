import { NextResponse } from "next/server"
import { requirePMSession } from "@/lib/pm-auth"
import { getAllOrders, getReturnRequests, getWalletTransactions } from "@/lib/sheets"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"
import {
  buildCustomerCancelOrderIdSet,
  enrichAdminCancelledOrder,
  isAdminCancelledOrder,
} from "@/lib/admin-cancel-orders"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { errorResponse } = await requirePMSession(["return_cancel_manager", "refund_manager"])
  if (errorResponse) return errorResponse

  try {
    const { searchParams } = new URL(request.url)
    const { page, limit } = parsePaginationParams(searchParams, 10)
    const statusFilter = searchParams.get("status")?.trim() || ""
    const search = searchParams.get("search")?.trim().toLowerCase() || ""

    const [orders, returns, walletTxs] = await Promise.all([
      getAllOrders(),
      getReturnRequests(),
      getWalletTransactions(),
    ])

    const customerCancelIds = buildCustomerCancelOrderIdSet(returns)
    const adminCancelled = orders
      .filter((o) => isAdminCancelledOrder(o, customerCancelIds))
      .map((o) => enrichAdminCancelledOrder(o, walletTxs))

    const sorted = sortByDateDesc(adminCancelled, (o) => o.cancellationDate || o.orderDate)

    const statusCounts: Record<string, number> = { All: sorted.length }
    for (const o of sorted) {
      statusCounts[o.refundStatus] = (statusCounts[o.refundStatus] || 0) + 1
    }

    let filtered = sorted
    if (statusFilter && statusFilter !== "All") {
      filtered = filtered.filter((o) => o.refundStatus === statusFilter)
    }
    if (search) {
      filtered = filtered.filter(
        (o) =>
          o.orderId.toLowerCase().includes(search) ||
          o.customerName.toLowerCase().includes(search) ||
          o.customerEmail.toLowerCase().includes(search) ||
          o.cancellationReason.toLowerCase().includes(search)
      )
    }

    const { items, pagination } = paginateItems(filtered, page, limit)

    return NextResponse.json(
      {
        success: true,
        orders: items,
        pagination,
        statusCounts,
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (err) {
    console.error("Failed to fetch admin-cancelled orders:", err)
    return NextResponse.json(
      { error: "Failed to load admin-cancelled orders" },
      { status: 500 }
    )
  }
}

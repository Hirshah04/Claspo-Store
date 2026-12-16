/**
 * @file app/api/product-manager/orders/route.ts
 * @description Protected API route for product manager to view all orders.
 * GET – Returns all orders with pagination, search, and status filters.
 */

import { NextResponse } from "next/server"
import { requirePMSession } from "@/lib/pm-auth"
import {
  getAllOrders,
  getOrderStatusCountsFromSheet,
  getPaginatedOrdersFromSheet,
} from "@/lib/sheets"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"

export async function GET(request: Request) {
  const { errorResponse } = await requirePMSession([
    "order_status_manager",
    "return_cancel_manager",
    "refund_manager",
  ])
  if (errorResponse) return errorResponse

  try {
    const { searchParams } = new URL(request.url)
    const search = searchParams.get("search")?.toLowerCase().trim() || ""
    const statusFilter = searchParams.get("status")?.trim() || ""
    const paymentFilter = searchParams.get("paymentStatus")?.trim() || ""
    const { page, limit } = parsePaginationParams(searchParams, 10)

    const hasFilters =
      Boolean(search) ||
      (Boolean(statusFilter) && statusFilter !== "All") ||
      (Boolean(paymentFilter) && paymentFilter !== "All")

    if (!hasFilters) {
      const [{ orders: paginated, pagination }, statusCounts] = await Promise.all([
        getPaginatedOrdersFromSheet(page, limit),
        getOrderStatusCountsFromSheet(),
      ])

      return NextResponse.json({
        success: true,
        orders: paginated,
        pagination,
        statusCounts,
      })
    }

    let orders = sortByDateDesc(await getAllOrders(), (o) => o.createdAt)

    const statusCounts: Record<string, number> = {}
    for (const o of orders) {
      const s = o.orderStatus || "Processing"
      statusCounts[s] = (statusCounts[s] || 0) + 1
    }

    // Filter by search (orderId, customerName, email, orderNumber)
    if (search) {
      orders = orders.filter(
        (o) =>
          o.orderId.toLowerCase().includes(search) ||
          o.orderNumber.toLowerCase().includes(search) ||
          o.customerName.toLowerCase().includes(search) ||
          o.email.toLowerCase().includes(search)
      )
    }

    // Filter by order status (supports single or comma-separated statuses)
    if (statusFilter && statusFilter !== "All") {
      const allowed = new Set(
        statusFilter
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      )
      orders = orders.filter((o) =>
        allowed.has((o.orderStatus || "Pending").toLowerCase())
      )
    }

    // Filter by payment status
    if (paymentFilter && paymentFilter !== "All") {
      orders = orders.filter(
        (o) => o.paymentStatus.toLowerCase() === paymentFilter.toLowerCase()
      )
    }

    const { items: paginated, pagination } = paginateItems(orders, page, limit)

    return NextResponse.json({
      success: true,
      orders: paginated,
      pagination,
      statusCounts,
    })
  } catch (err: any) {
    console.error("Failed to fetch orders for manager:", err)
    return NextResponse.json({ error: "Failed to fetch orders" }, { status: 500 })
  }
}

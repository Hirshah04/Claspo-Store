import { NextResponse } from "next/server"
import { requirePMSession } from "@/lib/pm-auth"
import { getAllOrders, getProducts, getReturnRequests } from "@/lib/sheets"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"

export async function GET(request: Request) {
  const { errorResponse } = await requirePMSession(["return_cancel_manager", "refund_manager"])
  if (errorResponse) return errorResponse

  try {
    const { searchParams } = new URL(request.url)
    const { page, limit } = parsePaginationParams(searchParams, 10)
    const statusFilter = searchParams.get("status")?.trim() || ""
    const search = searchParams.get("search")?.trim().toLowerCase() || ""

    const [returns, orders, products] = await Promise.all([
      getReturnRequests(),
      getAllOrders(),
      getProducts(true),
    ])

    const orderMap = new Map(orders.map((o) => [o.orderId, o]))
    const productMap = new Map(products.map((p) => [p.productId || p.id, p]))

    const enriched = sortByDateDesc(returns, (r) => r.createdAt).map((r) => {
      const order = orderMap.get(r.orderId)
      const firstPid = (r.productId || "").split(",")[0]
      const product = productMap.get(firstPid)
      const pack =
        r.packId && Array.isArray(product?.packOptions)
          ? product.packOptions.find((p) => p.id === (r.packId || "").split(",")[0])
          : undefined

      let orderItems: Array<{ name: string; packLabel?: string; quantity: number; imageUrl?: string }> = []
      try {
        if (order?.items && order.items.trim().startsWith("[")) {
          const parsed = JSON.parse(order.items)
          if (Array.isArray(parsed)) {
            orderItems = parsed.map((it) => ({
              name: String(it.name || "Product"),
              packLabel: it.packLabel ? String(it.packLabel) : undefined,
              quantity: Math.max(1, Math.floor(Number(it.quantity ?? it.qty) || 1)),
              imageUrl: it.imageUrl ? String(it.imageUrl) : undefined,
            }))
          }
        }
      } catch {}

      return {
        ...r,
        customerName: order?.customerName || "Customer",
        customerEmail: order?.email || "",
        customerPhone: order?.phoneNumber || "",
        productName:
          orderItems.length > 1
            ? `Full Order (${orderItems.length} items)`
            : orderItems[0]?.name || product?.name || r.productId,
        productImage: orderItems[0]?.imageUrl || product?.primaryImage || product?.imageUrl || "",
        packLabel:
          orderItems.length > 1
            ? `${r.returnQuantity} total units`
            : orderItems[0]?.packLabel || pack?.label || (r.packId ? r.packId : "Standard"),
        orderItems,
      }
    })

    const statusCounts: Record<string, number> = { All: enriched.length }
    for (const r of enriched) {
      statusCounts[r.returnStatus] = (statusCounts[r.returnStatus] || 0) + 1
    }

    let filtered = enriched
    if (statusFilter && statusFilter !== "All") {
      filtered = filtered.filter((r) => r.returnStatus === statusFilter)
    }
    if (search) {
      filtered = filtered.filter(
        (r) =>
          r.returnId.toLowerCase().includes(search) ||
          r.orderId.toLowerCase().includes(search) ||
          r.customerName.toLowerCase().includes(search) ||
          r.customerEmail.toLowerCase().includes(search) ||
          r.productName.toLowerCase().includes(search)
      )
    }

    const { items: paginated, pagination } = paginateItems(filtered, page, limit)

    return NextResponse.json({
      returns: paginated,
      pagination,
      statusCounts,
    })
  } catch (err: any) {
    console.error("Failed to load manager return requests:", err)
    return NextResponse.json({ error: "Failed to load return requests" }, { status: 500 })
  }
}

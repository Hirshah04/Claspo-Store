import { NextResponse } from "next/server"
import { getServerSession } from "next-auth/next"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import {
  createPmNotification,
  createReturnRequest,
  getOrdersByEmail,
  getProducts,
  getReturnRequests,
  getUserByEmail,
  getWalletTransactions,
} from "@/lib/sheets"
import { calculateEligibleRefundAmount } from "@/lib/return-refund"
import { getEffectivePricing } from "@/lib/pricing"
import { stripEmoji } from "@/lib/sanitize"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"

export const RETURN_WINDOW_DAYS = 7

const createReturnSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required."),
  requestType: z.enum(["Return", "Cancellation"]).optional().default("Return"),
  returnReason: z.string().trim().min(2, "Please select a reason.").max(120).transform(stripEmoji),
  returnDescription: z.string().trim().min(5, "Please provide additional details (at least 5 characters).").max(2000).transform(stripEmoji),
  supportingImages: z.array(z.string().url()).max(5).optional().default([]),
})

export async function GET(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const orderId = searchParams.get("orderId") || undefined
  const { page, limit } = parsePaginationParams(searchParams, 10)

  const user = await getUserByEmail(session.user.email)
  const customerId = user?.userId || session.user.email.toLowerCase()

  const allReturns = sortByDateDesc(
    await getReturnRequests({ customerId, orderId }),
    (r) => r.createdAt
  )
  const { items: returns, pagination } = paginateItems(allReturns, page, limit)
  return NextResponse.json({ returns, pagination })
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const parsed = createReturnSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid return request." },
        { status: 400 }
      )
    }

    const {
      orderId,
      requestType,
      returnReason,
      returnDescription,
      supportingImages,
    } = parsed.data

    const user = await getUserByEmail(session.user.email)
    const customerId = user?.userId || session.user.email.toLowerCase()

    const customerOrders = await getOrdersByEmail(session.user.email)
    const order = customerOrders.find((o) => o.orderId === orderId)
    if (!order) {
      return NextResponse.json(
        { error: "Order not found or does not belong to your account." },
        { status: 404 }
      )
    }

    const status = (order.orderStatus || order.status || "").trim()
    if (requestType === "Cancellation") {
      const cancellableStatuses = ["Pending", "Processing", "Accepted", "Packing", "Ready to Ship"]
      if (!cancellableStatuses.includes(status)) {
        return NextResponse.json(
          { error: "This order can no longer be cancelled at its current fulfillment stage." },
          { status: 400 }
        )
      }
    } else {
      if (status !== "Collected by Customer" && status !== "Delivered") {
        return NextResponse.json(
          { error: "Returns are only eligible after the order has been delivered and collected." },
          { status: 400 }
        )
      }

      const deliveredAnchor = order.collectedAt || order.updatedAt || order.createdAt
      if (deliveredAnchor) {
        const deliveredDate = new Date(deliveredAnchor)
        if (!Number.isNaN(deliveredDate.getTime())) {
          const elapsedDays = (Date.now() - deliveredDate.getTime()) / (1000 * 60 * 60 * 24)
          if (elapsedDays > RETURN_WINDOW_DAYS) {
            return NextResponse.json(
              { error: `The ${RETURN_WINDOW_DAYS}-day return window for this order has expired.` },
              { status: 400 }
            )
          }
        }
      }
    }

    // Resolve ALL ordered items from the original order record (full-order return only)
    let orderedItems: any[] = []
    try {
      if (order.items && order.items.trim().startsWith("[")) {
        const parsedItems = JSON.parse(order.items)
        if (Array.isArray(parsedItems)) orderedItems = parsedItems
      }
    } catch {}

    let totalOrderedUnits = 0
    let calculatedItemsSubtotal = 0
    const productIds: string[] = []
    const packIds: string[] = []

    if (orderedItems.length > 0) {
      let catalogProducts: Awaited<ReturnType<typeof getProducts>> | null = null
      for (const line of orderedItems) {
        const pid = String(line.productId || line.id || "")
        const packId = String(line.packId || "")
        const qty = Math.max(1, Math.floor(Number(line.quantity ?? line.qty) || 1))
        totalOrderedUnits += qty
        if (pid) productIds.push(pid)
        if (packId) packIds.push(packId)

        let unitPrice = Number(line.effectivePrice)
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
          if (!catalogProducts) catalogProducts = await getProducts(true)
          const catalogProduct = catalogProducts.find((p) => p.productId === pid || p.id === pid)
          if (catalogProduct) {
            const matchedPack =
              packId && Array.isArray(catalogProduct.packOptions)
                ? catalogProduct.packOptions.find((p) => p.id === packId)
                : undefined
            unitPrice = getEffectivePricing(matchedPack ?? catalogProduct).sellingPrice
          }
        }
        if (Number.isFinite(unitPrice) && unitPrice > 0) {
          calculatedItemsSubtotal += unitPrice * qty
        }
      }
    } else {
      totalOrderedUnits = 1
    }

    // Use eligible full-order amount from original order & wallet transaction records
    const walletTxs = await getWalletTransactions()
    const walletDebitedFromTx = walletTxs
      .filter((tx) => tx.transactionType === "Debit" && tx.orderId === order.orderId)
      .reduce((sum, tx) => sum + tx.amount, 0)

    const requestedAmount = calculateEligibleRefundAmount({
      order,
      requestType,
      walletDebitedFromTx,
      calculatedItemsSubtotal,
    })

    if (requestType !== "Cancellation" && requestedAmount <= 0) {
      return NextResponse.json({ error: "Unable to verify eligible return amount for this order." }, { status: 400 })
    }

    const returnRequest = await createReturnRequest({
      orderId: order.orderId,
      customerId,
      productId: productIds.length > 0 ? productIds.join(",") : "FULL_ORDER",
      packId: packIds.length > 0 ? packIds.join(",") : "FULL_ORDER",
      returnQuantity: totalOrderedUnits,
      returnReason,
      returnDescription,
      supportingImages,
      requestedAmount,
      requestType,
    })

    if (requestType === "Cancellation") {
      await createPmNotification({
        idempotencyKey: `NTF-CXL-REQ-${returnRequest.returnId}`,
        type: "CANCELLATION_REQUESTED",
        title: "Order Cancellation Requested",
        message: `Order ${order.orderId} by ${order.customerName || session.user.email} — Reason: ${returnReason}.`,
        orderId: order.orderId,
        customerName: order.customerName || session.user.email,
        createdAt: returnRequest.createdAt,
      }).catch(() => {})
    }

    // Best-effort notification email
    try {
      const { sendReturnStatusEmail } = await import("@/lib/email")
      await sendReturnStatusEmail({
        to: order.email || session.user.email,
        customerName: order.customerName || user?.fullName || "Customer",
        returnId: returnRequest.returnId,
        orderId: order.orderId,
        status: "Requested",
        amount: returnRequest.requestedAmount,
      })
    } catch (emailErr) {
      console.error("Failed to send return confirmation email:", emailErr)
    }

    return NextResponse.json({ success: true, returnRequest })
  } catch (err: any) {
    const msg = err?.message || "Failed to submit return request."
    const statusCode = msg.includes("already exists") ? 409 : 500
    return NextResponse.json({ error: msg }, { status: statusCode })
  }
}

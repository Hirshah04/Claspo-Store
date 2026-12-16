import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth/next"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import {
  cancelOrderByCustomer,
  getAllOrders,
  invalidateOrdersCache,
  creditCustomerWallet,
  restoreStockForOrder,
} from "@/lib/sheets"
import { cancelDelhiveryShipment } from "@/lib/delhivery"

const cancelSchema = z.object({
  reason: z.string().trim().max(500).optional().default("Cancelled by customer"),
})

const CANCELLABLE_STATUSES = new Set([
  "Pending",
  "Processing",
  "Accepted",
  "Packing",
  "Ready to Ship",
])

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const authSession = await getServerSession(authOptions)
    if (!authSession?.user?.email) {
      return NextResponse.json(
        { error: "Authentication required. Please log in to cancel an order." },
        { status: 401 }
      )
    }

    const { orderId } = await params
    if (!orderId) {
      return NextResponse.json({ error: "Order ID is required." }, { status: 400 })
    }

    let body: { reason?: string } = {}
    try {
      body = await request.json()
    } catch {
      // empty body is fine
    }

    const parsed = cancelSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid cancellation request." },
        { status: 400 }
      )
    }

    const reason = parsed.data.reason.trim() || "Cancelled by customer"
    const sessionEmail = authSession.user.email.trim().toLowerCase()

    invalidateOrdersCache()
    const orders = await getAllOrders()
    const order = orders.find((o) => o.orderId === orderId)

    if (!order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 })
    }

    if ((order.email || "").trim().toLowerCase() !== sessionEmail) {
      return NextResponse.json(
        { error: "You are not authorized to cancel this order." },
        { status: 403 }
      )
    }

    const currentStatus = (order.orderStatus || order.status || "Pending").trim()
    if (currentStatus === "Cancelled" || currentStatus === "Rejected") {
      return NextResponse.json(
        { error: `This order is already ${currentStatus.toLowerCase()}.` },
        { status: 409 }
      )
    }

    if (!CANCELLABLE_STATUSES.has(currentStatus)) {
      return NextResponse.json(
        {
          error: `Orders in "${currentStatus}" stage cannot be cancelled online. Please contact support for assistance.`,
        },
        { status: 409 }
      )
    }

    // 1. If a Delhivery shipment AWB was already created before pickup, cancel it
    if (order.awbNumber && order.bookingStatus !== "Cancelled") {
      try {
        const shipmentCancellation = await cancelDelhiveryShipment({
          awbNumber: order.awbNumber,
          currentShipmentStatus: order.shipmentStatus,
        })
        if (!shipmentCancellation.success || !shipmentCancellation.cancelled) {
          return NextResponse.json(
            { error: shipmentCancellation.error || "The carrier could not cancel this shipment. Please contact support." },
            { status: 409 }
          )
        }
      } catch (err) {
        console.error("Delhivery pre-pickup cancellation warning:", err)
        return NextResponse.json(
          { error: "The carrier could not confirm shipment cancellation. Please contact support before retrying." },
          { status: 502 }
        )
      }
    }

    // 2. Transition order status to Cancelled in Google Sheets
    const cancelRes = await cancelOrderByCustomer(orderId, reason, sessionEmail)
    if (!cancelRes.success) {
      return NextResponse.json(
        { error: cancelRes.error || "Failed to cancel order." },
        { status: 500 }
      )
    }

    // 3. Restore reserved stock
    let stockRestored = false
    try {
      const restoreRes = await restoreStockForOrder({
        eventId: `customer_cancel_${orderId}`,
        orderId,
        paymentId: order.transactionId || undefined,
      })
      stockRestored = !restoreRes.alreadyProcessed && !restoreRes.skippedNoDeduction
      revalidatePath("/")
      revalidatePath("/products")
      revalidatePath("/shop")
    } catch (err) {
      console.error("Stock restore failed on customer cancellation:", err)
    }

    // 4. Issue Razorpay refund automatically if paid online via Razorpay
    let refundIssued = false
    let refundError: string | undefined
    if (
      order.paymentStatus === "Paid" &&
      order.transactionId &&
      !order.transactionId.startsWith("WALLET-")
    ) {
      try {
        const Razorpay = (await import("razorpay")).default
        const razorpay = new Razorpay({
          key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID || "",
          key_secret: process.env.RAZORPAY_KEY_SECRET || "",
        })
        await razorpay.payments.refund(order.transactionId, {
          notes: {
            orderId,
            reason,
            cancelledBy: "customer",
          },
        })
        refundIssued = true
      } catch (err: any) {
        console.error("Razorpay refund failed on customer cancellation:", err)
        refundError = err?.message || "Automatic refund failed; support will process it manually."
      }
    }

    let walletCreditIssued = false
    let walletCreditError: string | undefined
    if (order.paymentStatus === "Paid" && order.discount > 0) {
      try {
        await creditCustomerWallet({
          customerId: order.userId || sessionEmail,
          amount: order.discount,
          referenceId: `customer_cancel_${orderId}`,
          orderId,
          description: `Wallet refund for cancelled order ${orderId}`,
          idempotencyKey: `WTX-CANCEL-${orderId}`,
        })
        walletCreditIssued = true
      } catch (err: any) {
        console.error("CLASPO Wallet refund failed on customer cancellation:", err)
        walletCreditError = err?.message || "Wallet refund failed; support will process it manually."
      }
    }

    revalidatePath("/track-order")
    revalidatePath("/account")
    revalidatePath("/secure-product-manager/orders")
    revalidatePath(`/secure-product-manager/orders/${orderId}`)
    revalidatePath("/secure-product-manager/order-tracking")

    return NextResponse.json({
      success: true,
      orderId,
      status: "Cancelled",
      stockRestored,
      refundIssued,
      refundError,
      walletCreditIssued,
      walletCreditError,
    })
  } catch (err: any) {
    console.error("Customer order cancellation error:", err)
    return NextResponse.json(
      { error: err?.message || "Unable to cancel order right now." },
      { status: 500 }
    )
  }
}

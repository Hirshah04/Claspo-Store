/**
 * @file app/api/product-manager/orders/[orderId]/reject/route.ts
 * @description Protected API route for product manager to reject a pending order.
 * POST – Rejects an order, optionally with a reason. Restores reserved stock.
 *        Initiates Stripe refund if payment was collected.
 */

import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requirePMSession } from "@/lib/pm-auth"
import { hasPMRole } from "@/lib/pm-roles"
import {
  rejectOrder,
  getAllOrders,
  getWalletTransactions,
  restoreStockForOrder,
  saveOrderRefundDetails,
} from "@/lib/sheets"
import { getOrderPaymentAllocation } from "@/lib/return-refund"

const rejectSchema = z.object({
  rejectionReason: z.string().trim().max(500).optional().default(""),
  refundPayment: z.boolean().default(false),
})

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["return_cancel_manager", "refund_manager"])
  if (errorResponse) return errorResponse

  const { orderId } = await params

  if (!orderId) {
    return NextResponse.json({ error: "Order ID is required" }, { status: 400 })
  }

  let body: { rejectionReason?: string; refundPayment?: boolean } = {}
  try {
    body = await request.json()
  } catch {
    // empty body is fine
  }

  const parsed = rejectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid request" },
      { status: 400 }
    )
  }

  if (parsed.data.refundPayment && !hasPMRole(session.roles, ["refund_manager"])) {
    return NextResponse.json(
      { error: "Forbidden: Refund Manager role is required to trigger payment refunds." },
      { status: 403 }
    )
  }

  const { rejectionReason, refundPayment } = parsed.data

  // Fetch and validate order
  const orders = await getAllOrders()
  const order = orders.find((o) => o.orderId === orderId)

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 })
  }

  if (order.orderStatus === "Rejected") {
    return NextResponse.json({ error: "Order is already rejected" }, { status: 409 })
  }

  if (order.orderStatus === "Accepted") {
    return NextResponse.json(
      { error: "Cannot reject an already accepted order" },
      { status: 409 }
    )
  }

  // 1. Reject the order in the database
  const rejectResult = await rejectOrder(orderId, rejectionReason, session.email)
  if (!rejectResult.success) {
    return NextResponse.json(
      { error: rejectResult.error || "Failed to reject order" },
      { status: 500 }
    )
  }

  // 2. Restore reserved stock
  let stockRestored = false
  try {
    const restoreResult = await restoreStockForOrder({
      eventId: `manager_reject_${orderId}`,
      orderId,
      paymentId: order.transactionId || undefined,
    })
    stockRestored = !restoreResult.alreadyProcessed && !restoreResult.skippedNoDeduction
    revalidatePath("/")
    revalidatePath("/products")
    revalidatePath("/shop")
  } catch (err) {
    console.error("Stock restore failed on rejection:", err)
  }

  // 3. Record refund status & optionally issue Razorpay refund if requested
  const walletTxs = await getWalletTransactions()
  const walletDebitedFromTx = walletTxs
    .filter((tx) => tx.transactionType === "Debit" && tx.orderId === order.orderId)
    .reduce((sum, tx) => sum + tx.amount, 0)
  const { totalPaid, externalPaid } = getOrderPaymentAllocation(order, walletDebitedFromTx)
  const isPaid = (order.paymentStatus || "").trim().toLowerCase() === "paid"
  const hasRefundablePayment = (isPaid || walletDebitedFromTx > 0) && totalPaid > 0

  let refundIssued = false
  let refundError: string | undefined
  let refundStatus = hasRefundablePayment ? "Refund Pending" : "No Refund Required"
  let refundMethod: string | undefined
  let refundTransactionId: string | undefined
  let refundAmount: number | undefined
  let refundDate: string | undefined
  let refundedBy: string | undefined

  if (
    refundPayment &&
    externalPaid > 0 &&
    order.transactionId &&
    !order.transactionId.startsWith("WALLET-") &&
    isPaid
  ) {
    try {
      const Razorpay = (await import("razorpay")).default
      const razorpay = new Razorpay({
        key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID || "",
        key_secret: process.env.RAZORPAY_KEY_SECRET || "",
      })
      const rzpRefund = await razorpay.payments.refund(order.transactionId, {
        amount: Math.round(externalPaid * 100),
        receipt: `adm_cxl_${orderId}`.slice(0, 40),
        notes: {
          orderId,
          reason: body.rejectionReason || "Order rejected by store manager",
        },
      })
      refundIssued = true
      refundStatus = rzpRefund?.status === "processed" ? "Refund Completed" : "Refund Initiated"
      refundMethod = "Razorpay"
      refundTransactionId = rzpRefund?.id
      refundAmount = externalPaid
      refundDate = new Date().toISOString()
      refundedBy = session.email
    } catch (err: any) {
      console.error("Razorpay refund failed:", err)
      refundError = err.message || "Refund failed"
      refundStatus = "Refund Failed"
      refundMethod = "Razorpay"
    }
  }

  await saveOrderRefundDetails({
    orderId,
    refundStatus,
    refundMethod,
    refundAmount,
    refundTransactionId,
    refundDate,
    refundedBy,
    refundError,
    cancelledBy: session.email,
  }).catch(() => {})

  revalidatePath("/secure-product-manager/orders")
  revalidatePath(`/secure-product-manager/orders/${orderId}`)
  revalidatePath("/secure-product-manager/order-tracking")
  revalidatePath("/secure-product-manager/cancel-orders")
  revalidatePath("/track-order")
  revalidatePath("/account")

  return NextResponse.json({
    success: true,
    message: "Order rejected successfully",
    orderId,
    rejectedAt: new Date().toISOString(),
    stockRestored,
    refundIssued,
    refundError,
  })
}

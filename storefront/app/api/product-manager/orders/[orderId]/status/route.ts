/**
 * @file app/api/product-manager/orders/[orderId]/status/route.ts
 * @description Protected API route for manager to transition an order through the lifecycle:
 *   Pending -> Accepted -> Packing -> Ready to Ship -> Shipping -> Collected by Customer
 *   Pending -> Rejected
 */

import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requirePMSession } from "@/lib/pm-auth"
import {
  getAllOrders,
  getWalletTransactions,
  saveOrderRefundDetails,
  transitionOrderStatus,
  restoreStockForOrder,
  ALLOWED_STATUS_TRANSITIONS,
} from "@/lib/sheets"
import { getOrderPaymentAllocation } from "@/lib/return-refund"
import { bookOrderWithDelhiveryIfNeeded } from "@/lib/delhivery-booking"

const transitionSchema = z.object({
  status: z.enum([
    "Accepted",
    "Rejected",
    "Cancelled",
    "Packing",
    "Ready to Ship",
    "Shipping",
    "Collected by Customer",
  ]),
  remarks: z.string().trim().max(500).optional(),
  rejectionReason: z.string().trim().max(500).optional(),
  refundPayment: z.boolean().default(false),
})

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["order_status_manager"])
  if (errorResponse) return errorResponse

  const { orderId } = await params
  if (!orderId) {
    return NextResponse.json({ error: "Order ID is required" }, { status: 400 })
  }

  let body: any = {}
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = transitionSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed" },
      { status: 400 }
    )
  }

  const { status: targetStatus, remarks, rejectionReason, refundPayment } = parsed.data

  // Fetch current order from database to validate state
  const orders = await getAllOrders()
  const order = orders.find((o) => o.orderId === orderId)
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 })
  }

  const currentStatus = order.orderStatus || "Pending"

  // Prevent duplicate status updates
  if (currentStatus === targetStatus) {
    return NextResponse.json(
      { error: `Order is already in "${targetStatus}" status.` },
      { status: 409 }
    )
  }

  // Validate allowed status transition sequence
  const allowedNext = ALLOWED_STATUS_TRANSITIONS[currentStatus] || []
  if (!allowedNext.includes(targetStatus)) {
    return NextResponse.json(
      {
        error: `Invalid transition: cannot move order from "${currentStatus}" to "${targetStatus}".`,
      },
      { status: 400 }
    )
  }

  // Payment safety rule: Do not allow failed-payment orders to enter fulfillment stages
  if (
    order.paymentStatus === "Failed" &&
    ["Accepted", "Packing", "Ready to Ship", "Shipping", "Collected by Customer"].includes(targetStatus)
  ) {
    return NextResponse.json(
      {
        error: "Cannot process fulfillment for an order with Failed payment status.",
      },
      { status: 400 }
    )
  }

  // Automatically book Delhivery shipment before moving to "Ready to Ship"
  let bookingInfo: { awbNumber?: string; shipmentId?: string; trackingUrl?: string; alreadyBooked?: boolean } | undefined
  if (targetStatus === "Ready to Ship") {
    const bookingResult = await bookOrderWithDelhiveryIfNeeded({
      orderId,
      changedBy: session.email,
    })
    if (!bookingResult.success) {
      revalidatePath("/secure-product-manager/orders")
      revalidatePath(`/secure-product-manager/orders/${orderId}`)
      revalidatePath("/secure-product-manager/order-tracking")
      return NextResponse.json(
        {
          error: bookingResult.error || "Delhivery shipment booking failed. Order status was retained.",
          bookingFailed: true,
          bookingError: bookingResult.error,
        },
        { status: 422 }
      )
    }
    bookingInfo = {
      awbNumber: bookingResult.awbNumber,
      shipmentId: bookingResult.shipmentId,
      trackingUrl: bookingResult.trackingUrl,
      alreadyBooked: bookingResult.alreadyBooked,
    }
  }

  // Perform database transition and record in OrderStatusHistory
  const defaultRemark =
    targetStatus === "Rejected"
      ? rejectionReason
      : targetStatus === "Ready to Ship" && bookingInfo?.awbNumber
      ? `Ready to Ship — Delhivery AWB: ${bookingInfo.awbNumber}`
      : `Status updated to ${targetStatus}`

  const result = await transitionOrderStatus({
    orderId,
    newStatus: targetStatus,
    changedBy: session.email,
    remarks: remarks || defaultRemark,
    rejectionReason,
  })

  if (!result.success) {
    return NextResponse.json(
      { error: result.error || `Failed to transition order to ${targetStatus}` },
      { status: 500 }
    )
  }

  // If rejected/cancelled, restore reserved stock and record refund status
  let stockRestored = false
  let refundIssued = false
  let refundError: string | undefined

  if (targetStatus === "Rejected" || targetStatus === "Cancelled") {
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
    } catch (stockErr) {
      console.error("Stock restore failed on rejection:", stockErr)
    }

    const walletTxs = await getWalletTransactions()
    const walletDebitedFromTx = walletTxs
      .filter((tx) => tx.transactionType === "Debit" && tx.orderId === order.orderId)
      .reduce((sum, tx) => sum + tx.amount, 0)
    const { totalPaid, externalPaid } = getOrderPaymentAllocation(order, walletDebitedFromTx)
    const isPaid = (order.paymentStatus || "").trim().toLowerCase() === "paid"
    const hasRefundablePayment = (isPaid || walletDebitedFromTx > 0) && totalPaid > 0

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
            reason: rejectionReason || remarks || "Order cancelled by manager",
          },
        })
        refundIssued = true
        refundStatus = rzpRefund?.status === "processed" ? "Refund Completed" : "Refund Initiated"
        refundMethod = "Razorpay"
        refundTransactionId = rzpRefund?.id
        refundAmount = externalPaid
        refundDate = new Date().toISOString()
        refundedBy = session.email
      } catch (rzpErr: any) {
        console.error("Razorpay refund failed:", rzpErr)
        refundError = rzpErr.message || "Razorpay refund failed"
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
  }

  // Revalidate relevant pages
  revalidatePath("/secure-product-manager/orders")
  revalidatePath(`/secure-product-manager/orders/${orderId}`)
  revalidatePath("/secure-product-manager/order-tracking")
  revalidatePath("/secure-product-manager/cancel-orders")
  revalidatePath("/track-order")
  revalidatePath("/account")

  return NextResponse.json({
    success: true,
    message: `Order status successfully updated to ${targetStatus}`,
    orderId,
    newStatus: targetStatus,
    order: result.order,
    booking: bookingInfo,
    stockRestored,
    refundIssued,
    refundError,
  })
}

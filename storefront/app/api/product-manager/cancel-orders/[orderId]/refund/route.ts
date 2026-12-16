import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requirePMSession } from "@/lib/pm-auth"
import {
  appendOrderStatusHistory,
  creditCustomerWallet,
  getAllOrders,
  getReturnRequests,
  getWalletTransactions,
  invalidateOrdersCache,
  saveOrderRefundDetails,
  withOrderRefundLock,
} from "@/lib/sheets"
import {
  buildCustomerCancelOrderIdSet,
  enrichAdminCancelledOrder,
  isAdminCancelledOrder,
} from "@/lib/admin-cancel-orders"
import { sendUpiRefundCompletedEmail } from "@/lib/email"

const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/
const UTR_REGEX = /^[a-zA-Z0-9\-_]{6,64}$/

const refundActionSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("wallet") }),
  z.object({
    method: z.literal("upi_initiate"),
    upiId: z
      .string()
      .trim()
      .regex(UPI_ID_REGEX, "Please enter a valid UPI ID (e.g. name@bank)."),
  }),
  z.object({
    method: z.literal("upi_confirm"),
    upiId: z
      .string()
      .trim()
      .regex(UPI_ID_REGEX, "Please enter a valid UPI ID (e.g. name@bank)."),
    utrNumber: z
      .string()
      .trim()
      .regex(
        UTR_REGEX,
        "Please enter a valid UPI Transaction ID / UTR Number (6-64 alphanumeric characters)."
      ),
    transferDate: z.string().trim().optional(),
    confirmed: z.literal(true, {
      message: "Please confirm that the UPI transfer succeeded.",
    }),
  }),
  z.object({
    method: z.literal("upi_fail"),
    reason: z.string().trim().max(300).optional(),
  }),
])

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["refund_manager"])
  if (errorResponse) return errorResponse

  const { orderId } = await params
  if (!orderId) {
    return NextResponse.json({ error: "Order ID is required" }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = refundActionSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid refund payload" },
      { status: 400 }
    )
  }

  const payload = parsed.data

  try {
    const result = await withOrderRefundLock(async () => {
      invalidateOrdersCache()
      const [orders, returns, walletTxs] = await Promise.all([
        getAllOrders(),
        getReturnRequests(),
        getWalletTransactions(),
      ])

      const order = orders.find((o) => o.orderId === orderId)
      if (!order) {
        return { status: 404, payload: { error: "Order not found" } }
      }

      const customerCancelIds = buildCustomerCancelOrderIdSet(returns)
      if (!isAdminCancelledOrder(order, customerCancelIds)) {
        return {
          status: 400,
          payload: { error: "Order is not an admin-cancelled order." },
        }
      }

      const enriched = enrichAdminCancelledOrder(order, walletTxs)
      const now = new Date().toISOString()

      if (
        enriched.refundStatus === "Refunded to Wallet" ||
        enriched.refundStatus === "Refund Initiated" ||
        enriched.refundStatus === "Refund Processing" ||
        enriched.refundStatus === "Refund Completed"
      ) {
        return {
          status: 409,
          payload: {
            error: `Refund already completed or in progress (${enriched.refundStatus}).`,
            order: enriched,
          },
        }
      }

      if (payload.method === "wallet") {
        if (!enriched.canRefundToWallet || enriched.eligibleTotalRefund <= 0) {
          return {
            status: 400,
            payload: { error: "This order has no eligible amount for a wallet refund." },
          }
        }

        const orderDebits = walletTxs.filter(
          (tx) => tx.transactionType === "Debit" && tx.orderId === order.orderId
        )
        const walletCustomerId =
          orderDebits[0]?.customerId ||
          order.userId ||
          order.email?.toLowerCase() ||
          order.orderId

        const creditRes = await creditCustomerWallet({
          customerId: walletCustomerId,
          amount: enriched.eligibleTotalRefund,
          referenceId: `admin_cancel_${order.orderId}`,
          orderId: order.orderId,
          description: `Admin cancellation refund for order ${order.orderId}`,
          idempotencyKey: `WTX-ADM-CXL-${order.orderId}`,
        })

        const refundId = order.refundId || `RFD-${Date.now()}-${order.orderId.slice(-4)}`

        await saveOrderRefundDetails({
          orderId: order.orderId,
          refundId,
          refundStatus: "Refunded to Wallet",
          refundMethod: "CLASPO Wallet",
          refundAmount: enriched.eligibleTotalRefund,
          refundTransactionId: creditRes.transaction.transactionId,
          refundDate: now,
          refundedBy: session.email,
          refundError: "",
          cancelledBy: order.cancelledBy || session.email,
          refundInitiatedAt: order.refundInitiatedAt || now,
          refundEmailStatus: "Not Required",
        })

        await appendOrderStatusHistory({
          historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          orderId: order.orderId,
          previousStatus: order.orderStatus || "Rejected",
          newStatus: order.orderStatus || "Rejected",
          changedAt: now,
          changedBy: session.email,
          remarks: `Refunded ₹${enriched.eligibleTotalRefund.toFixed(2)} to CLASPO Wallet (${creditRes.transaction.transactionId})`,
        }).catch(() => {})

        return {
          status: 200,
          payload: {
            success: true,
            refundStatus: "Refunded to Wallet",
            refundMethod: "CLASPO Wallet",
            refundAmount: enriched.eligibleTotalRefund,
            refundTransactionId: creditRes.transaction.transactionId,
            availableBalance: creditRes.availableBalance,
            alreadyProcessed: creditRes.alreadyProcessed,
          },
        }
      }

      if (!enriched.canRefundToGateway || enriched.eligibleGatewayRefund <= 0) {
        return {
          status: 400,
          payload: {
            error:
              enriched.gatewayDisabledReason ||
              "Payment method refund is not available for this order.",
          },
        }
      }

      if (payload.method === "upi_initiate") {
        const refundId =
          order.refundId || `RFD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
        const initiatedAt = order.refundInitiatedAt || now
        const amountStr = enriched.eligibleGatewayRefund.toFixed(2)
        const note = `CLASPO Refund ${order.orderId}`
        const upiLink = `upi://pay?pa=${encodeURIComponent(payload.upiId)}&pn=${encodeURIComponent("CLASPO")}&am=${encodeURIComponent(amountStr)}&cu=INR&tn=${encodeURIComponent(note)}&tr=${encodeURIComponent(refundId)}`

        await saveOrderRefundDetails({
          orderId: order.orderId,
          refundId,
          refundStatus: "UPI Transfer Initiated",
          refundMethod: "UPI Transfer",
          refundAmount: enriched.eligibleGatewayRefund,
          refundUpiId: payload.upiId,
          refundInitiatedAt: initiatedAt,
          refundedBy: session.email,
          refundError: "",
          cancelledBy: order.cancelledBy || session.email,
          refundEmailStatus: order.refundEmailStatus || "Not Sent",
        })

        await appendOrderStatusHistory({
          historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          orderId: order.orderId,
          previousStatus: order.orderStatus || "Rejected",
          newStatus: order.orderStatus || "Rejected",
          changedAt: now,
          changedBy: session.email,
          remarks: `UPI refund transfer initiated to ${payload.upiId} for ₹${amountStr} (${refundId})`,
        }).catch(() => {})

        return {
          status: 200,
          payload: {
            success: true,
            refundId,
            refundStatus: "UPI Transfer Initiated",
            refundAmount: enriched.eligibleGatewayRefund,
            upiId: payload.upiId,
            upiLink,
          },
        }
      }

      if (payload.method === "upi_fail") {
        const errMsg = payload.reason || "Admin marked UPI transfer as failed."
        await saveOrderRefundDetails({
          orderId: order.orderId,
          refundStatus: "Refund Failed",
          refundMethod: "UPI Transfer",
          refundAmount: enriched.eligibleGatewayRefund,
          refundedBy: session.email,
          refundError: errMsg,
          cancelledBy: order.cancelledBy || session.email,
        })

        return {
          status: 200,
          payload: {
            success: true,
            refundStatus: "Refund Failed",
            refundError: errMsg,
          },
        }
      }

      // method === "upi_confirm"
      if (order.refundTransactionId) {
        return {
          status: 409,
          payload: {
            error: `A refund transaction (${order.refundTransactionId}) has already been confirmed for this order.`,
          },
        }
      }

      const parsedTransferDate = payload.transferDate ? new Date(payload.transferDate) : new Date()
      const completedAt = Number.isNaN(parsedTransferDate.getTime())
        ? now
        : parsedTransferDate.toISOString()
      const refundId =
        order.refundId || `RFD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

      let emailSent = order.refundEmailStatus === "Sent"
      let emailStatus = order.refundEmailStatus || "Not Sent"
      let emailError: string | undefined

      if (!emailSent && order.email) {
        const emailRes = await sendUpiRefundCompletedEmail({
          to: order.email,
          customerName: order.customerName || "Customer",
          orderId: order.orderId,
          refundAmount: enriched.eligibleGatewayRefund,
          upiTransactionId: payload.utrNumber,
          customerUpiId: payload.upiId,
          refundDate: completedAt,
        })
        emailSent = emailRes.success
        emailStatus = emailRes.success ? "Sent" : "Failed"
        emailError = emailRes.error
      }

      await saveOrderRefundDetails({
        orderId: order.orderId,
        refundId,
        refundStatus: "Refund Completed",
        refundMethod: "UPI Transfer",
        refundAmount: enriched.eligibleGatewayRefund,
        refundUpiId: payload.upiId,
        refundTransactionId: payload.utrNumber,
        refundDate: completedAt,
        refundInitiatedAt: order.refundInitiatedAt || now,
        refundedBy: session.email,
        refundError: "",
        cancelledBy: order.cancelledBy || session.email,
        refundEmailStatus: emailStatus,
      })

      await appendOrderStatusHistory({
        historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        orderId: order.orderId,
        previousStatus: order.orderStatus || "Rejected",
        newStatus: order.orderStatus || "Rejected",
        changedAt: now,
        changedBy: session.email,
        remarks: `UPI refund of ₹${enriched.eligibleGatewayRefund.toFixed(2)} confirmed to ${payload.upiId} (UTR: ${payload.utrNumber})`,
      }).catch(() => {})

      return {
        status: 200,
        payload: {
          success: true,
          refundId,
          refundStatus: "Refund Completed",
          refundMethod: "UPI Transfer",
          refundAmount: enriched.eligibleGatewayRefund,
          refundUpiId: payload.upiId,
          refundTransactionId: payload.utrNumber,
          refundDate: completedAt,
          emailSent,
          emailStatus,
          emailError,
        },
      }
    })

    if (result.status === 200) {
      revalidatePath("/secure-product-manager/cancel-orders")
      revalidatePath("/secure-product-manager/orders")
      revalidatePath(`/secure-product-manager/orders/${orderId}`)
      revalidatePath("/wallet")
      revalidatePath("/track-order")
      revalidatePath("/account")
    }

    return NextResponse.json(result.payload, { status: result.status })
  } catch (err: any) {
    console.error("Failed to process admin cancel refund:", err)
    return NextResponse.json(
      { error: err?.message || "Failed to process refund." },
      { status: 500 }
    )
  }
}

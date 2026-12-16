import type { Order, ReturnRequestRecord, WalletTransactionRecord } from "./sheets"
import { calculateEligibleRefundAmount, getOrderPaymentAllocation } from "./return-refund"

export type AdminRefundStatus =
  | "Refund Pending"
  | "UPI Transfer Initiated"
  | "Refund Initiated"
  | "Refunded to Wallet"
  | "Refund Processing"
  | "Refund Completed"
  | "Refund Failed"
  | "No Refund Required"

export interface EnrichedAdminCancelledOrder {
  orderId: string
  orderNumber: string
  customerName: string
  customerEmail: string
  userId: string
  orderDate: string
  cancellationDate: string
  cancellationReason: string
  orderStatus: string
  paymentMethod: string
  paymentStatus: string
  transactionId: string
  originalOrderAmount: number
  subtotal: number
  shippingCharge: number
  couponDiscountAmount: number
  walletPaid: number
  externalPaid: number
  totalPaid: number
  eligibleTotalRefund: number
  eligibleGatewayRefund: number
  refundStatus: AdminRefundStatus
  refundMethod: string
  refundAmount: number
  refundTransactionId: string
  refundDate: string
  refundedBy: string
  refundError: string
  cancelledBy: string
  refundId: string
  refundUpiId: string
  refundInitiatedAt: string
  refundEmailStatus: string
  canRefundToWallet: boolean
  canRefundToGateway: boolean
  gatewayDisabledReason: string
}

const SETTLED_OR_IN_FLIGHT_REFUND_STATUSES = new Set([
  "Refund Initiated",
  "Refunded to Wallet",
  "Refund Processing",
  "Refund Completed",
  "No Refund Required",
])

export function isAdminCancelledOrder(
  order: Order,
  customerCancelOrderIds: Set<string>
): boolean {
  const status = (order.orderStatus || order.status || "").trim()
  if (status !== "Rejected" && status !== "Cancelled") return false
  if ((order.cancelledBy || "").trim() === "Customer") return false
  if (customerCancelOrderIds.has(order.orderId)) return false
  return true
}

export function buildCustomerCancelOrderIdSet(
  returns: ReturnRequestRecord[]
): Set<string> {
  const set = new Set<string>()
  for (const r of returns) {
    if (r.requestType === "Cancellation" && r.orderId) {
      set.add(r.orderId)
    }
  }
  return set
}

export function enrichAdminCancelledOrder(
  order: Order,
  walletTxs: WalletTransactionRecord[]
): EnrichedAdminCancelledOrder {
  const orderDebits = walletTxs.filter(
    (tx) => tx.transactionType === "Debit" && tx.orderId === order.orderId
  )
  const walletDebitedFromTx = orderDebits.reduce((sum, tx) => sum + tx.amount, 0)
  const { walletPaid, externalPaid, totalPaid } = getOrderPaymentAllocation(
    order,
    walletDebitedFromTx
  )

  const isPaid = (order.paymentStatus || "").trim().toLowerCase() === "paid"
  const eligibleTotalRefund = calculateEligibleRefundAmount({
    order,
    requestType: "Cancellation",
    walletDebitedFromTx,
  })

  const hasGatewayTx =
    Boolean(order.transactionId) &&
    !order.transactionId.startsWith("WALLET-") &&
    isPaid &&
    externalPaid > 0

  const eligibleGatewayRefund = hasGatewayTx
    ? Math.min(externalPaid, eligibleTotalRefund)
    : 0

  const rawRefundStatus = (order.refundStatus || "").trim() as AdminRefundStatus | ""
  const refundStatus: AdminRefundStatus = rawRefundStatus
    ? (rawRefundStatus as AdminRefundStatus)
    : eligibleTotalRefund > 0 && (isPaid || walletPaid > 0)
    ? "Refund Pending"
    : "No Refund Required"

  const isLocked = SETTLED_OR_IN_FLIGHT_REFUND_STATUSES.has(refundStatus)

  let gatewayDisabledReason = ""
  if (isLocked) {
    gatewayDisabledReason = `Refund status is already "${refundStatus}".`
  } else if (externalPaid <= 0 && walletPaid > 0) {
    gatewayDisabledReason =
      "Order was paid 100% via CLASPO Wallet (no external gateway payment)."
  } else if (!isPaid) {
    gatewayDisabledReason =
      "No online gateway payment was collected for this order (COD / unpaid)."
  } else if (!order.transactionId || order.transactionId.startsWith("WALLET-")) {
    gatewayDisabledReason = "No external payment gateway transaction ID recorded."
  } else if (eligibleGatewayRefund <= 0) {
    gatewayDisabledReason = "No eligible gateway-paid amount to refund."
  }

  const originalOrderAmount =
    totalPaid > 0
      ? totalPaid
      : Math.max(
          0,
          Number(order.subtotal || 0) -
            Number(order.couponDiscountAmount || 0) +
            Number(order.shippingCharge || 0)
        )

  return {
    orderId: order.orderId,
    orderNumber: order.orderNumber || order.orderId,
    customerName: order.customerName || "Customer",
    customerEmail: order.email || "",
    userId: order.userId || "",
    orderDate: order.createdAt || "",
    cancellationDate:
      order.cancellationDate || order.rejectedAt || order.updatedAt || order.createdAt || "",
    cancellationReason:
      order.cancellationReason || order.rejectionReason || "Cancelled by admin",
    orderStatus: order.orderStatus || order.status || "Cancelled",
    paymentMethod: order.paymentMethod || (walletPaid > 0 && externalPaid === 0 ? "CLASPO Wallet" : "Razorpay"),
    paymentStatus: order.paymentStatus || "Pending",
    transactionId: order.transactionId || "",
    originalOrderAmount,
    subtotal: Number(order.subtotal || 0),
    shippingCharge: Number(order.shippingCharge || 0),
    couponDiscountAmount: Number(order.couponDiscountAmount || 0),
    walletPaid,
    externalPaid,
    totalPaid,
    eligibleTotalRefund,
    eligibleGatewayRefund,
    refundStatus,
    refundMethod: order.refundMethod || "",
    refundAmount: Number(order.refundAmount || 0),
    refundTransactionId: order.refundTransactionId || "",
    refundDate: order.refundDate || "",
    refundedBy: order.refundedBy || "",
    refundError: order.refundError || "",
    cancelledBy: order.cancelledBy || order.lastStatusUpdatedBy || "Admin",
    refundId: order.refundId || "",
    refundUpiId: order.refundUpiId || "",
    refundInitiatedAt: order.refundInitiatedAt || "",
    refundEmailStatus: order.refundEmailStatus || "",
    canRefundToWallet: eligibleTotalRefund > 0 && !isLocked,
    canRefundToGateway: eligibleGatewayRefund > 0 && !isLocked,
    gatewayDisabledReason,
  }
}

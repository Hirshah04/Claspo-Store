export interface OrderRefundInput {
  subtotal?: number
  shippingCharge?: number
  discount?: number
  couponDiscountAmount?: number
  totalAmount?: number
  amount?: number
  paymentMethod?: string
  paymentStatus?: string
}

function roundCurrency(n: number): number {
  return Math.max(0, Math.round((Number(n) || 0) * 100) / 100)
}

export function getOrderPaymentAllocation(
  order: OrderRefundInput,
  walletDebitedFromTx?: number
): {
  walletPaid: number
  externalPaid: number
  totalPaid: number
  isFullyWalletPaid: boolean
  isPartiallyWalletPaid: boolean
} {
  const externalPaid = roundCurrency(Number(order.totalAmount ?? order.amount ?? 0))
  const discountField = roundCurrency(Number(order.discount ?? 0))
  const walletPaid =
    walletDebitedFromTx !== undefined && walletDebitedFromTx > 0
      ? roundCurrency(walletDebitedFromTx)
      : discountField
  const totalPaid = roundCurrency(externalPaid + walletPaid)
  const isFullyWalletPaid =
    walletPaid > 0 &&
    (externalPaid === 0 || (order.paymentMethod || "").trim().toLowerCase() === "claspo wallet")
  const isPartiallyWalletPaid = walletPaid > 0 && externalPaid > 0

  return {
    walletPaid,
    externalPaid,
    totalPaid,
    isFullyWalletPaid,
    isPartiallyWalletPaid,
  }
}

export function calculateEligibleRefundAmount(params: {
  order: OrderRefundInput
  requestType: "Return" | "Cancellation"
  walletDebitedFromTx?: number
  calculatedItemsSubtotal?: number
}): number {
  const { order, requestType, walletDebitedFromTx, calculatedItemsSubtotal = 0 } = params
  const isPaid = (order.paymentStatus || "").trim().toLowerCase() === "paid"
  const { walletPaid, totalPaid } = getOrderPaymentAllocation(order, walletDebitedFromTx)

  if (requestType === "Cancellation") {
    if (!isPaid && walletPaid <= 0) return 0
    if (totalPaid > 0) return totalPaid
    return roundCurrency(
      Number(order.subtotal) > 0 ? Number(order.subtotal) : calculatedItemsSubtotal
    )
  }

  const rawSubtotal = Number(order.subtotal) > 0 ? Number(order.subtotal) : calculatedItemsSubtotal
  const couponDiscount = roundCurrency(Number(order.couponDiscountAmount ?? 0))
  const netItemsAmount =
    rawSubtotal > 0
      ? roundCurrency(Math.max(0, rawSubtotal - couponDiscount))
      : roundCurrency(Math.max(0, totalPaid - roundCurrency(Number(order.shippingCharge ?? 0))))

  if ((isPaid || walletPaid > 0) && totalPaid > 0) {
    return roundCurrency(Math.min(netItemsAmount, totalPaid))
  }

  return netItemsAmount
}

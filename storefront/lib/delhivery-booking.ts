import {
  bookDelhiveryShipment,
  calculatePackageDimensionsAndWeight,
} from "@/lib/delhivery"
import {
  getAllOrders,
  getProducts,
  invalidateOrdersCache,
  saveOrderBookingFailure,
  saveOrderShipmentBooking,
  withBookingLock,
  type Order,
} from "@/lib/sheets"

function parseDimensionsString(dimStr?: string): { length: number; width: number; height: number } | null {
  if (!dimStr) return null
  const m = dimStr.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i)
  if (!m) return null
  const length = Number(m[1])
  const width = Number(m[2])
  const height = Number(m[3])
  if (length > 0 && width > 0 && height > 0) {
    return { length, width, height }
  }
  return null
}

function extractPincodeFromAddress(address?: string): string {
  if (!address) return ""
  const m = address.match(/\b([1-9][0-9]{5})\b/)
  return m ? m[1] : ""
}

export async function bookOrderWithDelhiveryIfNeeded(params: {
  orderId: string
  changedBy: string
}): Promise<{
  success: boolean
  alreadyBooked?: boolean
  awbNumber?: string
  shipmentId?: string
  trackingUrl?: string
  order?: Order | null
  error?: string
}> {
  return withBookingLock(async () => {
    invalidateOrdersCache()
    const orders = await getAllOrders()
    const order = orders.find((o) => o.orderId === params.orderId)
    if (!order) {
      return { success: false, error: "Order not found." }
    }

    // Strict idempotency: never book a second active shipment if AWB or Booked status already exists
    // (Allow rebooking only if the previous shipment was confirmed Cancelled)
    const isPreviousCancelled = order.cancellationStatus === "Cancelled" || order.bookingStatus === "Cancelled"
    if (!isPreviousCancelled && ((order.awbNumber && order.awbNumber.trim() !== "") || order.bookingStatus === "Booked")) {
      return {
        success: true,
        alreadyBooked: true,
        awbNumber: order.awbNumber,
        shipmentId: order.shipmentId,
        trackingUrl: order.trackingUrl,
        order,
      }
    }

    let parsedItems: Array<{ productId?: string; name?: string; quantity?: number; qty?: number }> = []
    try {
      if (order.items && order.items.trim().startsWith("[")) {
        const arr = JSON.parse(order.items)
        if (Array.isArray(arr)) parsedItems = arr
      }
    } catch {}

    let totalQty = 0
    const descParts: string[] = []
    for (const it of parsedItems) {
      const q = Math.max(1, Math.floor(Number(it.quantity ?? it.qty) || 1))
      totalQty += q
      if (it.name) descParts.push(`${it.name} x${q}`)
    }
    if (totalQty <= 0) totalQty = 1

    let dims = parseDimensionsString(order.shipmentDimensions)
    let actualWeightGrams = order.shipmentActualWeight || 0

    if (!dims || actualWeightGrams <= 0) {
      if (parsedItems.length > 0) {
        const catalog = await getProducts(true)
        const calcInput = parsedItems
          .map((it) => {
            const p = catalog.find(
              (c) => (it.productId && (c.productId === it.productId || c.id === it.productId)) || c.name === it.name
            )
            return p ? { product: p, quantity: Math.max(1, Math.floor(Number(it.quantity ?? it.qty) || 1)) } : null
          })
          .filter((x): x is { product: (typeof catalog)[number]; quantity: number } => Boolean(x))

        if (calcInput.length > 0) {
          const pkg = calculatePackageDimensionsAndWeight(calcInput)
          if (!("error" in pkg)) {
            if (!dims) dims = pkg.dimensions
            if (actualWeightGrams <= 0) actualWeightGrams = pkg.actualWeightGrams
          }
        }
      }
    }

    const deliveryPincode = (order.deliveryPincode || extractPincodeFromAddress(order.shippingAddress)).trim()
    const orderValue = (order.subtotal || 0) + (order.shippingCharge || 0) || order.totalAmount || order.amount || 1

    const booking = await bookDelhiveryShipment({
      orderId: order.orderId,
      customerName: order.customerName,
      phoneNumber: order.phoneNumber,
      shippingAddress: order.shippingAddress,
      deliveryPincode,
      productsDesc: descParts.join(", ") || order.product || "CLASPO Order",
      quantity: totalQty,
      actualWeightGrams: actualWeightGrams > 0 ? actualWeightGrams : 500,
      lengthCm: dims?.length || 15,
      widthCm: dims?.width || 12,
      heightCm: dims?.height || 10,
      paymentMethod: order.paymentMethod || "Prepaid",
      orderValue,
      collectableCodAmount: order.totalAmount || order.amount || 0,
    })

    if (!booking.success || !booking.awbNumber) {
      const errMsg = booking.error || "Delhivery shipment booking failed."
      await saveOrderBookingFailure({
        orderId: order.orderId,
        errorMessage: errMsg,
        changedBy: params.changedBy,
      })
      return { success: false, error: errMsg }
    }

    const updatedOrder = await saveOrderShipmentBooking({
      orderId: order.orderId,
      shipmentId: booking.shipmentId || order.orderId,
      awbNumber: booking.awbNumber,
      courierName: booking.courierName || "Delhivery",
      trackingUrl: booking.trackingUrl || `https://www.delhivery.com/track/package/${encodeURIComponent(booking.awbNumber)}`,
      bookingDate: booking.bookingDate || new Date().toISOString(),
      changedBy: params.changedBy,
    })

    return {
      success: true,
      alreadyBooked: false,
      awbNumber: booking.awbNumber,
      shipmentId: booking.shipmentId,
      trackingUrl: booking.trackingUrl,
      order: updatedOrder,
    }
  })
}

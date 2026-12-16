import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { requirePMSession } from "@/lib/pm-auth"
import { bookOrderWithDelhiveryIfNeeded } from "@/lib/delhivery-booking"
import { getAllOrders, transitionOrderStatus } from "@/lib/sheets"

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["order_status_manager"])
  if (errorResponse) return errorResponse

  const { orderId } = await params
  if (!orderId) {
    return NextResponse.json({ error: "Order ID is required" }, { status: 400 })
  }

  const orders = await getAllOrders()
  const order = orders.find((o) => o.orderId === orderId)
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 })
  }

  if (order.awbNumber && order.bookingStatus === "Booked") {
    return NextResponse.json(
      {
        success: true,
        alreadyBooked: true,
        awbNumber: order.awbNumber,
        shipmentId: order.shipmentId,
        trackingUrl: order.trackingUrl,
        order,
      },
      { status: 200 }
    )
  }

  const booking = await bookOrderWithDelhiveryIfNeeded({
    orderId,
    changedBy: session.email,
  })

  if (!booking.success) {
    revalidatePath(`/secure-product-manager/orders/${orderId}`)
    revalidatePath("/secure-product-manager/order-tracking")
    return NextResponse.json(
      { error: booking.error || "Delhivery booking retry failed.", bookingFailed: true },
      { status: 422 }
    )
  }

  let updatedOrder = booking.order
  const currentStatus = order.orderStatus || "Pending"
  if (currentStatus === "Accepted" || currentStatus === "Packing") {
    const trans = await transitionOrderStatus({
      orderId,
      newStatus: "Ready to Ship",
      changedBy: session.email,
      remarks: `Ready to Ship — Delhivery AWB: ${booking.awbNumber}`,
    })
    if (trans.success && trans.order) {
      updatedOrder = trans.order
    }
  }

  revalidatePath("/secure-product-manager/orders")
  revalidatePath(`/secure-product-manager/orders/${orderId}`)
  revalidatePath("/secure-product-manager/order-tracking")
  revalidatePath("/track-order")

  return NextResponse.json({
    success: true,
    awbNumber: booking.awbNumber,
    shipmentId: booking.shipmentId,
    trackingUrl: booking.trackingUrl,
    order: updatedOrder,
  })
}

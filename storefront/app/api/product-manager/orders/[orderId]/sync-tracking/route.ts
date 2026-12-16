import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { requirePMSession } from "@/lib/pm-auth"
import { fetchDelhiveryTracking } from "@/lib/delhivery"
import { applyDelhiveryTrackingEvent, getAllOrders } from "@/lib/sheets"

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["order_status_manager"])
  if (errorResponse) return errorResponse

  const { orderId } = await params
  const orders = await getAllOrders()
  const order = orders.find((o) => o.orderId === orderId)
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 })
  }

  if (!order.awbNumber) {
    return NextResponse.json(
      { error: "No Delhivery AWB is linked to this order yet." },
      { status: 400 }
    )
  }

  const trackRes = await fetchDelhiveryTracking(order.awbNumber)
  if (!trackRes.success || !trackRes.classification) {
    return NextResponse.json(
      { error: trackRes.error || "Unable to fetch Delhivery tracking status." },
      { status: 502 }
    )
  }

  const c = trackRes.classification
  const applied = await applyDelhiveryTrackingEvent({
    awbNumber: order.awbNumber,
    shipmentStatus: c.shipmentStatus,
    eventType: c.eventType,
    eventLocation: c.eventLocation,
    instructions: c.instructions,
    eventTimestamp: c.eventTimestamp,
    isPickedUp: c.isPickedUp,
    isDelivered: c.isDelivered,
    isException: c.isException,
    isCancelled: c.isCancelled,
    isRto: c.isRto,
    source: "manual",
    initiatorEmail: session.email,
  })

  if (
    applied.newOrderStatus === "Collected by Customer" &&
    applied.previousOrderStatus !== "Collected by Customer" &&
    order.email
  ) {
    try {
      const { sendOrderStatusEmail } = await import("@/lib/email")
      await sendOrderStatusEmail({
        to: order.email,
        customerName: order.customerName || "Customer",
        orderId: order.orderId,
        product: order.product || "CLASPO Order",
        status: "Delivered",
        comments: `Delivered by Delhivery (AWB: ${order.awbNumber})`,
      })
    } catch {}
  }

  revalidatePath("/track-order")
  revalidatePath("/secure-product-manager/orders")
  revalidatePath(`/secure-product-manager/orders/${orderId}`)
  revalidatePath("/secure-product-manager/order-tracking")

  const refreshed = await getAllOrders()
  const updatedOrder = refreshed.find((o) => o.orderId === orderId) ?? order

  return NextResponse.json({
    success: true,
    classification: c,
    applied,
    order: updatedOrder,
  })
}

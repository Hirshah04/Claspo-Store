import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requirePMSession } from "@/lib/pm-auth"
import { cancelDelhiveryShipment } from "@/lib/delhivery"
import { getAllOrders, saveOrderShipmentCancellation } from "@/lib/sheets"

const cancelSchema = z.object({
  cancellationReason: z
    .string()
    .trim()
    .min(3, "Please provide a cancellation reason (at least 3 characters).")
    .max(500),
})

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["return_cancel_manager"])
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

  const parsed = cancelSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid cancellation reason" },
      { status: 400 }
    )
  }

  const orders = await getAllOrders()
  const order = orders.find((o) => o.orderId === orderId)
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 })
  }

  if (order.cancellationStatus === "Cancelled" || order.bookingStatus === "Cancelled") {
    return NextResponse.json(
      { error: "This shipment has already been cancelled." },
      { status: 409 }
    )
  }

  if (!order.awbNumber || order.bookingStatus !== "Booked") {
    return NextResponse.json(
      { error: "This order does not have a booked Delhivery shipment to cancel." },
      { status: 400 }
    )
  }

  const delhiveryRes = await cancelDelhiveryShipment({
    awbNumber: order.awbNumber,
    currentShipmentStatus: order.shipmentStatus,
  })

  const saved = await saveOrderShipmentCancellation({
    orderId: order.orderId,
    awbNumber: order.awbNumber,
    shipmentStatus: delhiveryRes.shipmentStatus,
    cancellationReason: parsed.data.cancellationReason,
    changedBy: session.email,
    confirmedCancelled: delhiveryRes.cancelled,
    isRto: delhiveryRes.isRto,
    apiMessage: delhiveryRes.error || delhiveryRes.apiMessage,
  })

  revalidatePath("/secure-product-manager/orders")
  revalidatePath(`/secure-product-manager/orders/${orderId}`)
  revalidatePath("/secure-product-manager/order-tracking")
  revalidatePath("/track-order")
  revalidatePath("/account")

  if (!delhiveryRes.cancelled) {
    return NextResponse.json(
      {
        error: delhiveryRes.error || "Delhivery rejected the cancellation request.",
        apiMessage: delhiveryRes.apiMessage,
        order: saved.order,
      },
      { status: 422 }
    )
  }

  return NextResponse.json({
    success: true,
    alreadyCancelled: saved.alreadyCancelled,
    isRto: delhiveryRes.isRto,
    apiMessage: delhiveryRes.apiMessage,
    order: saved.order,
  })
}

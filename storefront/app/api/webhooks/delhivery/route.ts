import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import crypto from "crypto"
import { classifyDelhiveryEvent } from "@/lib/delhivery"
import { applyDelhiveryTrackingEvent, getAllOrders } from "@/lib/sheets"

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export async function POST(request: Request) {
  const configuredSecret = (process.env.DELHIVERY_WEBHOOK_SECRET || "").trim()
  if (!configuredSecret) {
    return NextResponse.json(
      { error: "Delhivery webhook secret is not configured." },
      { status: 503 }
    )
  }

  const url = new URL(request.url)
  const headerSecret =
    request.headers.get("x-delhivery-webhook-secret") ||
    request.headers.get("x-webhook-secret") ||
    ""
  const authHeader = request.headers.get("authorization") || ""
  const bearerSecret = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : ""
  const querySecret = url.searchParams.get("secret") || ""
  const providedSecret = (headerSecret || bearerSecret || querySecret).trim()

  if (!providedSecret || !timingSafeMatch(providedSecret, configuredSecret)) {
    return NextResponse.json({ error: "Unauthorized webhook request" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const shipment = body?.Shipment || body?.shipment || body
    const statusObj = shipment?.Status || shipment?.status || body

    const awbNumber = String(
      shipment?.AWB || shipment?.awb || shipment?.waybill || body?.waybill || body?.awb || ""
    ).trim()

    if (!awbNumber) {
      return NextResponse.json({ error: "Missing AWB/waybill in webhook payload" }, { status: 400 })
    }

    const classification = classifyDelhiveryEvent({
      status: typeof statusObj === "string" ? statusObj : statusObj?.Status || statusObj?.status,
      statusType: statusObj?.StatusType || statusObj?.status_type || body?.status_type,
      statusLocation: statusObj?.StatusLocation || statusObj?.location || body?.location,
      instructions: statusObj?.Instructions || statusObj?.instructions || body?.instructions,
      statusDateTime: statusObj?.StatusDateTime || statusObj?.timestamp || body?.timestamp,
    })

    const result = await applyDelhiveryTrackingEvent({
      awbNumber,
      shipmentStatus: classification.shipmentStatus,
      eventType: classification.eventType,
      eventLocation: classification.eventLocation,
      instructions: classification.instructions,
      eventTimestamp: classification.eventTimestamp,
      isPickedUp: classification.isPickedUp,
      isDelivered: classification.isDelivered,
      isException: classification.isException,
      isCancelled: classification.isCancelled,
      isRto: classification.isRto,
      source: "webhook",
    })

    if (
      result.matched &&
      result.orderId &&
      result.newOrderStatus === "Collected by Customer" &&
      result.previousOrderStatus !== "Collected by Customer"
    ) {
      try {
        const orders = await getAllOrders()
        const order = orders.find((o) => o.orderId === result.orderId)
        if (order?.email) {
          const { sendOrderStatusEmail } = await import("@/lib/email")
          await sendOrderStatusEmail({
            to: order.email,
            customerName: order.customerName || "Customer",
            orderId: order.orderId,
            product: order.product || "CLASPO Order",
            status: "Delivered",
            comments: `Delivered by Delhivery (AWB: ${awbNumber})`,
          })
        }
      } catch (emailErr) {
        console.error("Failed to send delivery email on Delhivery webhook:", emailErr)
      }
    }

    if (result.matched && result.orderId) {
      revalidatePath("/track-order")
      revalidatePath("/account")
      revalidatePath("/secure-product-manager/orders")
      revalidatePath(`/secure-product-manager/orders/${result.orderId}`)
      revalidatePath("/secure-product-manager/order-tracking")
    }

    return NextResponse.json({ received: true, ...result })
  } catch (err: any) {
    console.error("Delhivery webhook error:", err)
    return NextResponse.json(
      { error: err?.message || "Failed to process Delhivery webhook" },
      { status: 500 }
    )
  }
}

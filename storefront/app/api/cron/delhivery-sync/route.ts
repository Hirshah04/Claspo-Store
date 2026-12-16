import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { fetchDelhiveryTracking } from "@/lib/delhivery"
import { getProductManagerSession } from "@/lib/pm-auth"
import { applyDelhiveryTrackingEvent, getAllOrders } from "@/lib/sheets"

export async function GET(request: Request) {
  const cronSecret = (process.env.CRON_SECRET || "").trim()
  const authHeader = request.headers.get("authorization") || ""
  const hasValidCronAuth =
    Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`

  let pmSessionEmail: string | undefined
  if (!hasValidCronAuth) {
    const pmSession = await getProductManagerSession()
    if (!pmSession) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    pmSessionEmail = pmSession.email
  }

  try {
    const orders = await getAllOrders()
    const activeShipments = orders.filter(
      (o) =>
        Boolean(o.awbNumber && o.awbNumber.trim()) &&
        (o.orderStatus === "Ready to Ship" || o.orderStatus === "Shipping")
    )

    const results: Array<{
      orderId: string
      awbNumber: string
      status?: string
      newOrderStatus?: string
      error?: string
    }> = []

    let anyUpdated = false

    for (const order of activeShipments) {
      const awb = order.awbNumber!.trim()
      const trackRes = await fetchDelhiveryTracking(awb)
      if (!trackRes.success || !trackRes.classification) {
        results.push({ orderId: order.orderId, awbNumber: awb, error: trackRes.error })
        continue
      }

      const c = trackRes.classification
      const applied = await applyDelhiveryTrackingEvent({
        awbNumber: awb,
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
        source: "cron",
        initiatorEmail: pmSessionEmail,
      })

      if (!applied.duplicateEvent) {
        anyUpdated = true
      }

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
            comments: `Delivered by Delhivery (AWB: ${awb})`,
          })
        } catch {}
      }

      results.push({
        orderId: order.orderId,
        awbNumber: awb,
        status: c.shipmentStatus,
        newOrderStatus: applied.newOrderStatus,
      })
    }

    if (anyUpdated) {
      revalidatePath("/track-order")
      revalidatePath("/account")
      revalidatePath("/secure-product-manager/orders")
      revalidatePath("/secure-product-manager/order-tracking")
    }

    return NextResponse.json({
      success: true,
      checked: activeShipments.length,
      results,
    })
  } catch (err: any) {
    console.error("Delhivery cron sync error:", err)
    return NextResponse.json(
      { error: err?.message || "Delhivery sync failed" },
      { status: 500 }
    )
  }
}

import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requirePMSession } from "@/lib/pm-auth"
import { hasPMRole } from "@/lib/pm-roles"
import { cancelDelhiveryShipment } from "@/lib/delhivery"
import {
  getAllOrders,
  getReturnRequestById,
  saveOrderShipmentCancellation,
  updateReturnRequestStatus,
  type ReturnStatus,
} from "@/lib/sheets"

const updateReturnSchema = z.object({
  nextStatus: z.enum(["Approved", "Return Received", "Wallet Credited", "Rejected"]),
  managerRemarks: z.string().trim().max(1000).optional(),
  approvedAmount: z.number().min(0).optional(),
})

export async function PATCH(
  request: Request,
  context: { params: Promise<{ returnId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["return_cancel_manager", "refund_manager"])
  if (errorResponse) return errorResponse

  try {
    const { returnId } = await context.params
    const body = await request.json()
    const parsed = updateReturnSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid return update" },
        { status: 400 }
      )
    }

    if (parsed.data.nextStatus === "Wallet Credited") {
      if (!hasPMRole(session.roles, ["refund_manager"])) {
        return NextResponse.json(
          { error: "Forbidden: Refund Manager role is required to approve/issue refunds." },
          { status: 403 }
        )
      }
    } else if (!hasPMRole(session.roles, ["return_cancel_manager"])) {
      return NextResponse.json(
        { error: "Forbidden: Return & Cancellation Manager role is required for this action." },
        { status: 403 }
      )
    }

    const existingRecord = await getReturnRequestById(returnId)
    if (!existingRecord) {
      return NextResponse.json({ error: "Return/cancellation request not found." }, { status: 404 })
    }

    let delhiveryCancellationResult: { cancelled?: boolean; isRto?: boolean; apiMessage?: string } | undefined

    if (
      existingRecord.requestType === "Cancellation" &&
      (parsed.data.nextStatus === "Approved" ||
        parsed.data.nextStatus === "Return Received" ||
        parsed.data.nextStatus === "Wallet Credited")
    ) {
      const orders = await getAllOrders()
      const order = orders.find((o) => o.orderId === existingRecord.orderId)
      if (order && order.awbNumber && order.bookingStatus === "Booked" && order.cancellationStatus !== "Cancelled") {
        const delhiveryRes = await cancelDelhiveryShipment({
          awbNumber: order.awbNumber,
          currentShipmentStatus: order.shipmentStatus,
        })
        await saveOrderShipmentCancellation({
          orderId: order.orderId,
          awbNumber: order.awbNumber,
          shipmentStatus: delhiveryRes.shipmentStatus,
          cancellationReason:
            existingRecord.returnReason || parsed.data.managerRemarks || "Customer requested cancellation",
          changedBy: session.email,
          confirmedCancelled: delhiveryRes.cancelled,
          isRto: delhiveryRes.isRto,
          apiMessage: delhiveryRes.error || delhiveryRes.apiMessage,
        })
        delhiveryCancellationResult = {
          cancelled: delhiveryRes.cancelled,
          isRto: delhiveryRes.isRto,
          apiMessage: delhiveryRes.error || delhiveryRes.apiMessage,
        }
        if (parsed.data.nextStatus === "Wallet Credited" && !delhiveryRes.cancelled) {
          return NextResponse.json(
            {
              error:
                delhiveryRes.error ||
                "Delhivery shipment could not be cancelled before pickup. Cannot complete cancellation yet.",
              delhiveryCancellationResult,
            },
            { status: 422 }
          )
        }
      }
    }

    const result = await updateReturnRequestStatus({
      returnId,
      nextStatus: parsed.data.nextStatus as ReturnStatus,
      managerRemarks: parsed.data.managerRemarks,
      approvedAmount: parsed.data.approvedAmount,
    })

    revalidatePath("/secure-product-manager/returns")
    revalidatePath("/secure-product-manager/orders")
    revalidatePath(`/secure-product-manager/orders/${result.record.orderId}`)
    revalidatePath("/track-order")
    revalidatePath("/wallet")
    revalidatePath("/account")

    // Best-effort customer email notification
    try {
      const orders = await getAllOrders()
      const order = orders.find((o) => o.orderId === result.record.orderId)
      if (order?.email) {
        const { sendReturnStatusEmail } = await import("@/lib/email")
        await sendReturnStatusEmail({
          to: order.email,
          customerName: order.customerName || "Customer",
          returnId: result.record.returnId,
          orderId: result.record.orderId,
          status: result.record.returnStatus,
          amount:
            result.record.returnStatus === "Wallet Credited"
              ? result.record.approvedAmount
              : result.record.requestedAmount,
          remarks: result.record.managerRemarks || undefined,
          walletBalance: result.walletCredited?.availableBalance,
        })
      }
    } catch (emailErr) {
      console.error("Failed to send return status email:", emailErr)
    }

    return NextResponse.json({
      success: true,
      returnRequest: result.record,
      walletCredited: result.walletCredited,
      delhiveryCancellationResult,
    })
  } catch (err: any) {
    const msg = err?.message || "Failed to update return request."
    const status = msg.includes("not found") ? 404 : msg.includes("Invalid") || msg.includes("required") ? 400 : 500
    return NextResponse.json({ error: msg }, { status })
  }
}

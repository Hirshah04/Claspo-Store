import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import crypto from "crypto"
import {
  appendOrder,
  confirmCouponRedemption,
  deductStockForOrder,
  generateNextOrderId,
  getOrderByPaymentId,
  getProducts,
  appendOrderStatusHistory,
  logUserActivity,
  releaseCouponRedemption,
  withCouponLock,
  type StockOrderLineInput,
} from "@/lib/sheets"
import { getEffectivePricing } from "@/lib/pricing"

export async function POST(request: Request) {
  try {
    const rawBody = await request.text()
    const signature = request.headers.get("x-razorpay-signature")

    const webhookSecret =
      process.env.RAZORPAY_WEBHOOK_SECRET ||
      process.env.RAZORPAY_KEY_SECRET ||
      ""

    if (webhookSecret) {
      if (!signature) {
        return NextResponse.json({ error: "Missing webhook signature" }, { status: 400 })
      }
      const expectedSignature = crypto
        .createHmac("sha256", webhookSecret)
        .update(rawBody)
        .digest("hex")

      if (expectedSignature !== signature) {
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 })
      }
    }

    const event = JSON.parse(rawBody)
    const eventType = event.event

    if (eventType === "payment.captured" || eventType === "order.paid") {
      const payment = event.payload?.payment?.entity
      if (!payment) {
        return NextResponse.json({ received: true, message: "No payment payload" })
      }

      const paymentId = payment.id
      const existing = await getOrderByPaymentId(paymentId)
      if (existing) {
        return NextResponse.json({ received: true, message: "Order already recorded" })
      }

      const notes = payment.notes || {}
      const orderId = await generateNextOrderId()
      const amount = payment.amount ? payment.amount / 100 : 0
      const customerEmail = payment.email || notes.email || ""
      const customerName = notes.customerName || "Customer"

      await appendOrder({
        orderId,
        userId: notes.userId || undefined,
        customerName,
        email: customerEmail,
        phoneNumber: payment.contact || notes.phoneNumber || "",
        shippingAddress: notes.shippingAddress || "",
        customerGstin: notes.customerGstin || "",
        items: notes.productSummary || "Razorpay Order",
        product: notes.productSummary || "Razorpay Order",
        subtotal: notes.subtotal ? Number(notes.subtotal) : amount,
        shippingCharge: notes.shippingCharge ? Number(notes.shippingCharge) : 0,
        totalAmount: amount,
        amount,
        paymentMethod: "Razorpay",
        paymentStatus: "Paid",
        orderStatus: "Accepted",
        paymentId,
        deliveryPincode: notes.deliveryPincode || undefined,
        ...(notes.couponCode
          ? {
              couponCode: String(notes.couponCode).trim().toUpperCase(),
              couponDiscountPercent: Number(notes.couponDiscountPercent) || 0,
              couponDiscountAmount: Number(notes.couponDiscountAmount) || 0,
            }
          : {}),
      })

      if (notes.couponCode && customerEmail) {
        await withCouponLock(() =>
          confirmCouponRedemption({
            couponId: notes.couponId ? String(notes.couponId) : undefined,
            couponCode: String(notes.couponCode),
            customerEmail,
            orderId,
            discountPercentage: Number(notes.couponDiscountPercent) || 0,
            discountAmount: Number(notes.couponDiscountAmount) || 0,
          })
        ).catch(() => {})
      }

      await appendOrderStatusHistory({
        historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        orderId,
        previousStatus: "Created",
        newStatus: "Accepted",
        changedAt: new Date().toISOString(),
        changedBy: customerEmail,
        remarks: `Order recorded via Razorpay Webhook (${paymentId})`,
      }).catch(() => {})

      revalidatePath("/")
      revalidatePath("/shop")
      revalidatePath("/secure-product-manager/order-tracking")

      try {
        const { sendOrderConfirmationEmail } = await import("@/lib/email")
        await sendOrderConfirmationEmail({
          to: customerEmail,
          customerName,
          orderId,
          product: notes.productSummary || "Razorpay Order",
          amount,
        })
      } catch (e) {
        console.error("Webhook email notification error:", e)
      }

      return NextResponse.json({ received: true, orderId })
    }

    if (eventType === "payment.failed") {
      const payment = event.payload?.payment?.entity
      const notes = payment?.notes || {}
      const reason = payment?.error_description || payment?.error_reason || "Payment failed"
      const customerEmail = payment?.email || notes.email || ""
      if (notes.couponCode && customerEmail) {
        await withCouponLock(() =>
          releaseCouponRedemption({
            couponCode: String(notes.couponCode),
            customerEmail,
            orderId: payment?.order_id,
          })
        ).catch(() => {})
      }
      if (customerEmail) {
        await logUserActivity(
          notes.userId || customerEmail,
          "PAYMENT_FAILED",
          `Razorpay payment failed (${payment?.id || "N/A"}): ${reason}`
        ).catch(() => {})
      }
      return NextResponse.json({ received: true, status: "payment_failed_logged" })
    }

    return NextResponse.json({ received: true })
  } catch (err: any) {
    console.error("Razorpay webhook processing error:", err)
    return NextResponse.json({ error: err.message || "Webhook error" }, { status: 500 })
  }
}

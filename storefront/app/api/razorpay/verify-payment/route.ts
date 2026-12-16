import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import crypto from "crypto"
import Razorpay from "razorpay"
import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import {
  appendOrder,
  confirmCouponRedemption,
  deductStockForOrder,
  debitCustomerWallet,
  generateNextOrderId,
  getOrderByPaymentId,
  getProducts,
  getUserByEmail,
  appendOrderStatusHistory,
  logUserActivity,
  withCouponLock,
  type StockOrderLineInput,
} from "@/lib/sheets"
import { getEffectivePricing } from "@/lib/pricing"
import { generateInvoiceToken } from "@/lib/invoice-token"
import { isValidGstin, sanitizeGstin } from "@/lib/gst-invoice"
import { CHECKOUT_PHONE_REGEX } from "@/lib/sanitize"

export async function POST(request: Request) {
  try {
    const authSession = await getServerSession(authOptions)
    if (!authSession?.user?.email) {
      return NextResponse.json(
        { error: "Authentication required. Please log in to complete payment." },
        { status: 401 }
      )
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET
    if (!keySecret) {
      return NextResponse.json({ error: "Razorpay secret key not configured" }, { status: 500 })
    }

    const body = await request.json()
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      orderDetails,
    } = body

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { error: "Missing required Razorpay payment confirmation fields" },
        { status: 400 }
      )
    }

    // ── Cryptographic Signature Verification ─────────────────────────────────
    const expectedSignature = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex")

    if (expectedSignature !== razorpay_signature) {
      console.error("Razorpay signature verification failed!")
      return NextResponse.json(
        { error: "Payment verification failed: Signature mismatch." },
        { status: 400 }
      )
    }

    // ── Idempotency Check ────────────────────────────────────────────────────
    const existingOrder = await getOrderByPaymentId(razorpay_payment_id)
    if (existingOrder) {
      const invoiceToken = generateInvoiceToken(razorpay_payment_id)
      return NextResponse.json({
        success: true,
        orderId: existingOrder.orderId,
        paymentId: razorpay_payment_id,
        invoiceToken,
      })
    }

    const {
      userId,
      customerName,
      email,
      phoneNumber,
      shippingAddress,
      customerGstin: rawCustomerGstin,
      deliveryPincode,
      subtotal,
      shippingCharge,
      totalAmount,
      orderItems = [],
      productSummary,
      shippingProvider,
      shipmentActualWeight,
      shipmentChargeableWeight,
      shipmentDimensions,
    } = orderDetails || {}

    const cleanPhoneNumber = String(phoneNumber || "").trim()
    if (!CHECKOUT_PHONE_REGEX.test(cleanPhoneNumber)) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit phone number." },
        { status: 400 }
      )
    }

    const customerGstin = sanitizeGstin(rawCustomerGstin)
    if (customerGstin && !isValidGstin(customerGstin)) {
      return NextResponse.json(
        { error: "Please enter a valid 15-character GSTIN (e.g. 24ABCDE1234F1Z5)." },
        { status: 400 }
      )
    }

    const orderId = await generateNextOrderId()

    // Verify any wallet deduction and coupon details from Razorpay's server-side order notes (never trust client values)
    let serverWalletApplied = 0
    let serverCouponId = ""
    let serverCouponCode = ""
    let serverCouponDiscountPercent = 0
    let serverCouponDiscountAmount = 0
    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID
    if (keyId) {
      try {
        const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret })
        const rzpOrder = await rzp.orders.fetch(razorpay_order_id)
        const notes = (rzpOrder?.notes as any) || {}
        const noteWallet = Number(notes.walletApplied || 0)
        if (Number.isFinite(noteWallet) && noteWallet > 0) {
          serverWalletApplied = Math.round(noteWallet * 100) / 100
        }
        if (notes.couponCode) {
          serverCouponId = String(notes.couponId || "").trim()
          serverCouponCode = String(notes.couponCode || "").trim().toUpperCase()
          serverCouponDiscountPercent = Number(notes.couponDiscountPercent) || 0
          serverCouponDiscountAmount = Number(notes.couponDiscountAmount) || 0
        }
      } catch (rzpErr) {
        console.error("Failed to fetch Razorpay order notes for wallet/coupon check:", rzpErr)
      }
    }

    if (serverWalletApplied > 0) {
      const dbUser = await getUserByEmail(authSession.user.email)
      const walletCustomerId = dbUser?.userId || userId || authSession.user.email.toLowerCase()
      await debitCustomerWallet({
        customerId: walletCustomerId,
        amount: serverWalletApplied,
        referenceId: razorpay_payment_id,
        orderId,
        description: `Wallet applied on order ${orderId}`,
        idempotencyKey: `WTX-ORD-${razorpay_payment_id}`,
      })
    }

    // Parse items for stock deduction
    const lineItems: StockOrderLineInput[] = orderItems.map((item: any) => ({
      productId: item.pid,
      name: item.name,
      quantity: Math.max(1, Number(item.qty) || 1),
      colorName: item.cname,
      colorId: item.cid,
      packId: item.packId,
      packQuantity: item.packQty ? Number(item.packQty) : undefined,
    }))

    // Deduct stock in Google Sheets
    const deductionResult = await deductStockForOrder({
      eventId: razorpay_payment_id,
      orderId,
      paymentId: razorpay_payment_id,
      items: lineItems,
    })

    // Snapshot detailed products for invoice / orders sheet
    const catalogProducts = await getProducts(true)
    const structuredItems = lineItems.map((line) => {
      const matched =
        (line.productId
          ? catalogProducts.find((p) => p.productId === line.productId || p.id === line.productId)
          : undefined) ||
        (line.name
          ? catalogProducts.find((p) => p.name.trim().toLowerCase() === line.name!.trim().toLowerCase())
          : undefined)

      const matchedPack =
        matched && Array.isArray(matched.packOptions) && matched.packOptions.length > 0 && (line.packId || line.packQuantity)
          ? matched.packOptions.find((p) => p.id === line.packId) ??
            matched.packOptions.find((p) => p.quantity === line.packQuantity)
          : undefined
      const pricing = matched
        ? getEffectivePricing(matchedPack ?? matched)
        : null
      return {
        productId: matched?.productId || matched?.id || line.productId || "",
        name: matched?.name || line.name || "Product",
        description: matched?.shortDescription || matched?.description || "",
        hsn: matched?.hsn || "",
        imageUrl: matched?.primaryImage || matched?.imageUrl || matched?.additionalImages?.[0]?.url || "",
        colorName: line.colorName || "",
        colorId: line.colorId || "",
        packId: matchedPack?.id || line.packId || "",
        packLabel: matchedPack?.label || "",
        packQuantity: matchedPack?.quantity || line.packQuantity || 1,
        quantity: line.quantity,
        regularPrice: pricing ? pricing.regularPrice : undefined,
        discountPrice: pricing && pricing.hasDiscount ? pricing.sellingPrice : null,
        effectivePrice: pricing ? pricing.sellingPrice : undefined,
        igstRate: matchedPack?.igstRate ?? matched?.igstRate ?? 0,
        cess: matchedPack?.cess ?? matched?.cess ?? 0,
        grossAmount: matchedPack?.grossAmount ?? matched?.grossAmount,
        discountAmount: matchedPack?.discountAmount ?? matched?.discountAmount,
        taxableValue: matchedPack?.taxableValue ?? matched?.taxableValue,
        igstAmount: matchedPack?.igstAmount ?? matched?.igstAmount,
        cgstAmount: matchedPack?.cgstAmount ?? matched?.cgstAmount,
      }
    })

    // Save order into Google Sheets
    await appendOrder({
      orderId,
      userId: userId || undefined,
      customerName: customerName || "Customer",
      email: email || authSession.user.email,
      phoneNumber: phoneNumber || "",
      shippingAddress: shippingAddress || "",
      customerGstin,
      items: structuredItems.length > 0 ? JSON.stringify(structuredItems) : (productSummary || "Razorpay Order"),
      product: productSummary || "Razorpay Order",
      subtotal: Number(subtotal) || 0,
      shippingCharge: Number(shippingCharge) || 0,
      discount: serverWalletApplied,
      totalAmount: Number(totalAmount) || 0,
      amount: Number(totalAmount) || 0,
      paymentMethod: "Razorpay",
      paymentStatus: "Paid",
      orderStatus: "Accepted",
      paymentId: razorpay_payment_id,
      deliveryPincode: deliveryPincode || undefined,
      shippingProvider: shippingProvider || "Delhivery",
      shipmentActualWeight: shipmentActualWeight ? Number(shipmentActualWeight) : undefined,
      shipmentChargeableWeight: shipmentChargeableWeight ? Number(shipmentChargeableWeight) : undefined,
      shipmentDimensions: shipmentDimensions || undefined,
      ...(serverCouponCode
        ? {
            couponCode: serverCouponCode,
            couponDiscountPercent: serverCouponDiscountPercent,
            couponDiscountAmount: serverCouponDiscountAmount,
          }
        : {}),
    })

    if (serverCouponCode) {
      await withCouponLock(() =>
        confirmCouponRedemption({
          couponId: serverCouponId || undefined,
          couponCode: serverCouponCode,
          customerEmail: authSession.user!.email!,
          orderId,
          discountPercentage: serverCouponDiscountPercent,
          discountAmount: serverCouponDiscountAmount,
        })
      ).catch((err) => console.error("Coupon redemption confirm error:", err))
    }

    // Record order status history
    await appendOrderStatusHistory({
      historyId: `HST-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      orderId,
      previousStatus: "Created",
      newStatus: "Accepted",
      changedAt: new Date().toISOString(),
      changedBy: email || authSession.user.email,
      remarks: `Paid via Razorpay (Payment ID: ${razorpay_payment_id})`,
    }).catch(() => {})

    // Revalidate paths for instant frontend update
    revalidatePath("/")
    revalidatePath("/products")
    revalidatePath("/shop")
    revalidatePath("/secure-product-manager/order-tracking")
    for (const updated of deductionResult.updatedProducts) {
      if (updated.handle) {
        revalidatePath(`/products/${updated.handle}`)
      }
    }

    // Send order confirmation email via Gmail SMTP
    try {
      const { sendOrderConfirmationEmail } = await import("@/lib/email")
      await sendOrderConfirmationEmail({
        to: email || authSession.user.email,
        customerName: customerName || "Customer",
        orderId,
        product: productSummary || "Razorpay Order",
        amount: Number(totalAmount) || 0,
      })
    } catch (emailErr) {
      console.error("Failed to send Razorpay confirmation email:", emailErr)
    }

    // Log activity
    if (userId) {
      await logUserActivity(
        userId,
        "PAYMENT_SUCCESS",
        `Payment successful via Razorpay for order ${orderId} (₹${totalAmount})`
      ).catch(() => {})
    }

    const invoiceToken = generateInvoiceToken(razorpay_payment_id)

    return NextResponse.json({
      success: true,
      orderId,
      paymentId: razorpay_payment_id,
      invoiceToken,
    })
  } catch (err: any) {
    console.error("Razorpay verify-payment error:", err)
    return NextResponse.json(
      { error: err?.message || "Internal server error verifying Razorpay payment." },
      { status: 500 }
    )
  }
}

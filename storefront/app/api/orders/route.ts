/**
 * @file app/api/orders/route.ts
 * @description Public-facing API route for order operations.
 *   POST – Called after a successful Razorpay payment to record a new order
 *          in the Google Sheet. Validates input with Zod before writing.
 *          Returns the generated orderId on success.
 *   GET  – Fetches all orders belonging to a specific customer email.
 *          Used by the /track-order page after Google OAuth sign-in.
 *          Requires ?email= query parameter.
 *
 * @owner Heet-P
 * @lastModified May 16, 2026
 */

import { NextResponse } from "next/server"
import { appendOrder, getOrderByPaymentId } from "@/lib/sheets"
import { generateInvoiceToken } from "@/lib/invoice-token"
import { z } from "zod"
import { rateLimit } from "@/lib/rate-limit"
import { stripEmoji } from "@/lib/sanitize"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"

const orderSchema = z.object({
  customerName: z.string().min(1).transform(stripEmoji),
  email:        z.email(),
  product:      z.string().min(1).transform(stripEmoji),
  amount:       z.number().positive(),
  paymentId:    z.string().min(1),
})

// Order creation is handled via Razorpay payment verification and webhooks.

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  let email = searchParams.get("email")

  // Require a valid NextAuth session and verify the session email matches
  // the requested email so customers can only see their own orders.
  try {
    const { getServerSession } = await import("next-auth")
    const { authOptions } = await import("@/lib/auth")
    const session = await getServerSession(authOptions)

    if (!session?.user?.email) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    if (!email) {
      email = session.user.email
    } else if (session.user.email.toLowerCase() !== email.toLowerCase()) {
      return NextResponse.json({ error: "Forbidden: You can only access your own orders" }, { status: 403 })
    }
  } catch {
    return NextResponse.json({ error: "Authentication check failed" }, { status: 500 })
  }

  try {
    const { page, limit } = parsePaginationParams(searchParams, 10)
    const { getOrdersByEmail, getOrderStatusHistory } = await import("@/lib/sheets")
    const allOrders = sortByDateDesc(await getOrdersByEmail(email), (o) => o.createdAt)
    const { items: pageOrders, pagination } = paginateItems(allOrders, page, limit)
    const enriched = await Promise.all(
      pageOrders.map(async (o) => {
        const history = await getOrderStatusHistory(o.orderId)
        return {
          ...o,
          history,
        }
      })
    )
    return NextResponse.json({ orders: enriched, pagination })
  } catch (err) {
    console.error("Failed to fetch orders:", err)
    return NextResponse.json({ orders: [] }, { status: 500 })
  }
}

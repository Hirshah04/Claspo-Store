/**
 * @file app/api/shipping/calculate/route.ts
 * @description Secure server-side shipping rate calculation endpoint for Delhivery.
 *
 * Rules:
 *   - PIN code is strictly validated (6 digits).
 *   - Product weights, dimensions, and prices are fetched strictly from server-side database.
 *     Client-supplied weights, dimensions, and prices are NEVER trusted.
 *   - Stops calculation and names the offending product if any product is missing dimensions/weight.
 *   - No fake or automatic ₹0 free shipping.
 */

import { NextResponse } from "next/server"
import { z } from "zod"
import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { getCouponByCode, getCouponRecipients, getCouponRedemptions, getProducts } from "@/lib/sheets"
import { getEffectivePricing } from "@/lib/pricing"
import { isEligibleForFreeShipping } from "@/lib/shipping"
import {
  calculateCouponDiscount,
  normalizeCouponCode,
  validateCouponForCustomer,
} from "@/lib/coupons"
import {
  calculateDelhiveryShippingRate,
  isValidPincode,
} from "@/lib/delhivery"

const calculateShippingSchema = z.object({
  pincode: z.string().trim().min(6).max(6),
  couponCode: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().optional(),
        handle: z.string().optional(),
        quantity: z.number().int().positive().max(1000),
        selectedPack: z
          .object({
            id: z.string(),
            quantity: z.number().int().min(1),
            label: z.string().optional(),
          })
          .nullable()
          .optional(),
      })
    )
    .min(1, "At least one product item is required."),
})

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const parsed = calculateShippingSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid shipping calculation request.",
        },
        { status: 400 }
      )
    }

    const { pincode, couponCode, items } = parsed.data

    if (!isValidPincode(pincode)) {
      return NextResponse.json(
        {
          success: false,
          error: "Please enter a valid 6-digit delivery PIN code.",
        },
        { status: 400 }
      )
    }

    // Fetch up-to-date products from Google Sheets
    const catalogProducts = await getProducts(true)

    // Resolve products and build item array
    const resolvedItems: Array<{ product: (typeof catalogProducts)[0]; quantity: number }> = []

    for (const item of items) {
      const match =
        (item.productId
          ? catalogProducts.find((p) => p.productId === item.productId || p.id === item.productId)
          : undefined) ||
        (item.handle
          ? catalogProducts.find(
              (p) =>
                p.handle === item.handle ||
                p.slug === item.handle ||
                p.id === item.handle ||
                p.productId === item.handle
            )
          : undefined)

      if (!match) {
        return NextResponse.json(
          {
            success: false,
            error: "One or more products in your cart could not be found in the catalog.",
          },
          { status: 400 }
        )
      }

      let productForShipping = match
      if (item.selectedPack && Array.isArray(match.packOptions) && match.packOptions.length > 0) {
        const matchedPack = match.packOptions.find(
          (p) => p.id === item.selectedPack!.id || p.quantity === item.selectedPack!.quantity
        )
        if (matchedPack) {
          productForShipping = {
            ...match,
            price: matchedPack.price,
            discountPrice: matchedPack.discountPrice ?? null,
            length: matchedPack.length ?? match.length,
            width: matchedPack.width ?? match.width,
            height: matchedPack.height ?? match.height,
            actualWeight: matchedPack.actualWeight ?? match.actualWeight,
            weightUnit: matchedPack.weightUnit ?? match.weightUnit,
          }
        }
      }

      resolvedItems.push({
        product: productForShipping,
        quantity: item.quantity,
      })
    }

    // Calculate merchandise subtotal using server-side effective prices and quantities
    let merchandiseSubtotal = 0
    for (const item of resolvedItems) {
      const { sellingPrice } = getEffectivePricing(item.product)
      merchandiseSubtotal += sellingPrice * item.quantity
    }

    let effectiveSubtotalForShipping = merchandiseSubtotal
    if (couponCode) {
      const authSession = await getServerSession(authOptions).catch(() => null)
      if (authSession?.user?.email) {
        const cleanCode = normalizeCouponCode(couponCode)
        const coupon = await getCouponByCode(cleanCode).catch(() => null)
        if (coupon) {
          const cleanEmail = authSession.user.email.toLowerCase()
          const [redemptions, recipients] = await Promise.all([
            getCouponRedemptions({
              couponId: coupon.couponId,
              customerEmail: cleanEmail,
            }).catch(() => []),
            coupon.distributionType === "Personal"
              ? getCouponRecipients({
                  couponId: coupon.couponId,
                  customerEmail: cleanEmail,
                }).catch(() => [])
              : Promise.resolve([]),
          ])
          const validation = validateCouponForCustomer({
            coupon,
            customerEmail: cleanEmail,
            redemptions,
            recipients,
          })
          if (validation.valid) {
            effectiveSubtotalForShipping = calculateCouponDiscount(
              merchandiseSubtotal,
              validation.coupon.discountPercentage
            ).discountedSubtotal
          }
        }
      }
    }

    const freeShipping = isEligibleForFreeShipping(effectiveSubtotalForShipping)

    // Calculate shipping rate using Delhivery shipping service
    const rateResult = await calculateDelhiveryShippingRate({
      destinationPincode: pincode,
      items: resolvedItems,
    })

    if (!rateResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: rateResult.error || "Unable to calculate shipping charges. Please try again.",
          unserviceable: rateResult.serviceable === false,
          unconfigured: rateResult.unconfigured === true,
          chargeableWeightGrams: rateResult.chargeableWeightGrams,
          dimensions: rateResult.dimensions,
        },
        { status: 422 }
      )
    }

    const finalShippingCharge = freeShipping ? 0 : (rateResult.shippingCharge ?? 0)

    let resolvedCity = (rateResult.city || "").trim()
    let resolvedState = (rateResult.state || "").trim()

    // Free permanent fallback via India Post public API if Delhivery did not include city/state
    if (!resolvedCity || !resolvedState) {
      try {
        const poRes = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(pincode)}`, {
          signal: AbortSignal.timeout(3500),
        })
        if (poRes.ok) {
          const poData = await poRes.json()
          const postOffice = Array.isArray(poData) ? poData[0]?.PostOffice?.[0] : null
          if (postOffice) {
            if (!resolvedCity) resolvedCity = String(postOffice.District || postOffice.Block || "").trim()
            if (!resolvedState) resolvedState = String(postOffice.State || "").trim()
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }

    return NextResponse.json({
      success: true,
      shippingCharge: finalShippingCharge,
      originalShippingCharge: rateResult.shippingCharge,
      isFreeShipping: freeShipping,
      merchandiseSubtotal,
      currency: rateResult.currency || "INR",
      shippingProvider: rateResult.shippingProvider,
      chargeableWeightGrams: rateResult.chargeableWeightGrams,
      actualWeightGrams: rateResult.actualWeightGrams,
      volumetricWeightGrams: rateResult.volumetricWeightGrams,
      dimensions: rateResult.dimensions,
      pincode: rateResult.destinationPincode,
      originPincode: rateResult.originPincode,
      city: resolvedCity,
      state: resolvedState,
    })
  } catch (err: any) {
    console.error("Shipping calculate API error:", err)
    return NextResponse.json(
      {
        success: false,
        error: "Unable to calculate shipping charges. Please try again.",
      },
      { status: 500 }
    )
  }
}

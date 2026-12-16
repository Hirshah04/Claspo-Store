import type { Product, ProductPackOption } from "@/lib/sheets"

export interface EffectivePricing {
  regularPrice: number
  discountPrice: number | null
  sellingPrice: number
  hasDiscount: boolean
  discountPercent: number
}

export function getEffectivePricing(product: Pick<Product, "price" | "discountPrice">): EffectivePricing {
  const regularPrice = Number.isFinite(Number(product.price)) ? Number(product.price) : 0
  const parsedDiscount =
    product.discountPrice != null && Number.isFinite(Number(product.discountPrice))
      ? Number(product.discountPrice)
      : null
  const hasDiscount = Boolean(
    parsedDiscount !== null && parsedDiscount > 0 && parsedDiscount < regularPrice
  )
  const sellingPrice = hasDiscount ? parsedDiscount! : regularPrice
  const discountPercent = hasDiscount
    ? Math.round(((regularPrice - parsedDiscount!) / regularPrice) * 100)
    : 0

  return {
    regularPrice,
    discountPrice: hasDiscount ? parsedDiscount : null,
    sellingPrice,
    hasDiscount,
    discountPercent,
  }
}

export interface PackPricingCalculation {
  mrp: number
  sellingPrice: number
  igstRate: number
  igstAmount: number
  grossAmount: number
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100
}

/**
 * Computes tax-inclusive IGST Amount and Gross Amount from MRP, Selling Price, and IGST Rate.
 * Formula:
 *   IGST Amount = Selling Price * IGST Rate / (100 + IGST Rate)
 *   Gross Amount = Selling Price - IGST Amount
 */
export function calculatePackPricing(params: {
  mrp: number
  sellingPrice: number
  igstRate: number
}): PackPricingCalculation {
  const mrp = round2(Math.max(0, params.mrp))
  const sellingPrice = round2(Math.max(0, params.sellingPrice))
  const igstRate = round2(Math.max(0, params.igstRate))
  const igstAmount = igstRate > 0 ? round2((sellingPrice * igstRate) / (100 + igstRate)) : 0
  const grossAmount = round2(sellingPrice)

  return {
    mrp,
    sellingPrice,
    igstRate,
    igstAmount,
    grossAmount,
  }
}

export interface ProductCardDisplayPricing extends EffectivePricing {
  hasPackOptions: boolean
  availablePacks: ProductPackOption[]
  allPacksUnavailable: boolean
  lowestPack: ProductPackOption | null
}

/**
 * Resolves the customer-facing product card price:
 * - For products with packOptions, picks the lowest Selling Price among active/available packs.
 * - If no pack is active/available, marks allPacksUnavailable = true.
 * - For products without packOptions, falls back to product-level getEffectivePricing.
 */
export function getProductCardDisplayPricing(
  product: Pick<Product, "price" | "discountPrice" | "packOptions">
): ProductCardDisplayPricing {
  const packs = Array.isArray(product.packOptions) ? product.packOptions : []
  const hasPackOptions = packs.length > 0

  if (!hasPackOptions) {
    return {
      ...getEffectivePricing(product),
      hasPackOptions: false,
      availablePacks: [],
      allPacksUnavailable: false,
      lowestPack: null,
    }
  }

  const availablePacks = packs.filter(
    (p) => p.status !== "Inactive" && p.available !== false && (p.stock == null || p.stock > 0)
  )

  if (availablePacks.length === 0) {
    return {
      regularPrice: 0,
      discountPrice: null,
      sellingPrice: 0,
      hasDiscount: false,
      discountPercent: 0,
      hasPackOptions: true,
      availablePacks: [],
      allPacksUnavailable: true,
      lowestPack: null,
    }
  }

  let bestPack = availablePacks[0]
  let bestPricing = getEffectivePricing(bestPack)

  for (let i = 1; i < availablePacks.length; i++) {
    const candidate = availablePacks[i]
    const candidatePricing = getEffectivePricing(candidate)
    if (
      candidatePricing.sellingPrice < bestPricing.sellingPrice ||
      (candidatePricing.sellingPrice === bestPricing.sellingPrice &&
        candidatePricing.regularPrice < bestPricing.regularPrice)
    ) {
      bestPack = candidate
      bestPricing = candidatePricing
    }
  }

  return {
    ...bestPricing,
    hasPackOptions: true,
    availablePacks,
    allPacksUnavailable: false,
    lowestPack: bestPack,
  }
}

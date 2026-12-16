import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { getProductManagerSession } from "@/lib/pm-auth"
import { calculatePackPricing } from "@/lib/pricing"
import {
  getProductById,
  invalidateProductsCache,
  updateProductById,
  deleteProductById,
} from "@/lib/sheets"

const mediaItemSchema = z.object({
  id: z.string().optional(),
  url: z.string().url(),
  publicId: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  isPrimary: z.boolean().optional(),
})

const videoItemSchema = z.object({
  id: z.string().optional(),
  url: z.string().url(),
  publicId: z.string().optional(),
  thumbnail: z.string().optional(),
  duration: z.number().optional(),
  title: z.string().optional(),
})

const reviewItemSchema = z.object({
  id: z.string().min(1),
  productId: z.string().optional(),
  customerId: z.string().optional(),
  reviewerName: z.string().trim().min(1, "Reviewer name is required").max(100),
  reviewerEmail: z.string().optional(),
  orderId: z.string().optional(),
  verified: z.boolean().optional(),
  title: z.string().trim().min(1, "Review title is required").max(150),
  description: z.string().trim().min(1, "Review description is required").max(2000),
  rating: z.number().int().min(1).max(5),
  createdAt: z.string().optional(),
})

const howToStepSchema = z.object({
  id: z.string().min(1),
  stepNumber: z.number().int().min(1),
  title: z.string().trim().max(150).optional(),
  instruction: z.string().trim().min(1, "Step instruction is required").max(2000),
})

const colorVariantSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Colour name is required").max(50),
  hex: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/, "Valid hex colour code is required"),
  available: z.boolean().default(true),
  activeStock: z.number().int().min(0, "Colour active stock cannot be negative").optional().nullable(),
  stock: z.number().int().min(0, "Colour stock cannot be negative").optional().nullable(),
})

const packOptionSchema = z.object({
  id: z.string().min(1),
  quantity: z.number().int().min(1, "Pack quantity must be at least 1").max(10000),
  label: z.string().trim().min(1, "Pack label is required").max(60),
  status: z.enum(["Active", "Inactive"]).optional(),
  price: z.number().min(0, "Pack price cannot be negative"),
  discountPrice: z.number().min(0, "Pack discount price cannot be negative").optional().nullable(),
  grossAmount: z.number().min(0).optional().nullable(),
  discountAmount: z.number().min(0).optional().nullable(),
  discountPercent: z.number().min(0).max(100).optional().nullable(),
  taxableValue: z.number().min(0).optional().nullable(),
  igstRate: z.number().min(0).optional().nullable(),
  igstAmount: z.number().min(0).optional().nullable(),
  cgstAmount: z.number().min(0).optional().nullable(),
  cess: z.number().min(0).optional().nullable(),
  available: z.boolean().default(true),
  activeStock: z.number().int().min(0, "Pack active stock cannot be negative").optional().nullable(),
  stock: z.number().int().min(0, "Pack stock cannot be negative").optional().nullable(),
  length: z.number().positive("Pack length must be positive (cm)").optional().nullable(),
  width: z.number().positive("Pack width must be positive (cm)").optional().nullable(),
  height: z.number().positive("Pack height must be positive (cm)").optional().nullable(),
  actualWeight: z.number().positive("Pack weight must be positive").optional().nullable(),
  weightUnit: z.enum(["g", "kg"]).optional().nullable(),
})

const updateProductSchema = z
  .object({
    productName: z.string().trim().min(2).max(150).optional(),
    slug: z.string().trim().max(100).optional(),
    sku: z.string().trim().max(50).optional(),
    category: z.string().trim().min(1).max(60).optional(),
    shortDescription: z.string().trim().max(300).optional(),
    description: z.string().trim().max(5000).optional(),
    price: z.number().min(0).optional(),
    discountPrice: z.number().min(0).optional().nullable(),
    activeStock: z.number().int().min(0).optional(),
    stock: z.number().int().min(0).optional(),
    length: z.number().positive("Length must be a positive number (cm)").optional(),
    width: z.number().positive("Width must be a positive number (cm)").optional(),
    height: z.number().positive("Height must be a positive number (cm)").optional(),
    actualWeight: z.number().positive("Actual weight must be a positive number").optional(),
    weightUnit: z.enum(["g", "kg"]).optional(),
    hsn: z.string().trim().min(1, "HSN code is required").max(20).optional(),
    igstRate: z.number().min(0, "IGST rate cannot be negative").optional(),
    cess: z.number().min(0, "CESS cannot be negative").optional(),
    grossAmount: z.number().min(0, "Gross Amount cannot be negative").optional(),
    discountAmount: z.number().min(0, "Discount Amount cannot be negative").optional(),
    taxableValue: z.number().min(0, "Taxable Value cannot be negative").optional(),
    igstAmount: z.number().min(0, "IGST Amount cannot be negative").optional(),
    cgstAmount: z.number().min(0, "CGST Amount cannot be negative").optional(),
    status: z.enum(["Active", "Inactive"]).optional(),
    primaryImage: z.string().optional(),
    additionalImages: z.array(mediaItemSchema).optional(),
    primaryVideo: z.string().optional(),
    additionalVideos: z.array(videoItemSchema).optional(),
    reviews: z.array(reviewItemSchema).optional(),
    howToUse: z.array(howToStepSchema).optional(),
    colors: z
      .array(colorVariantSchema)
      .optional()
      .refine(
        (colors) => {
          if (!colors) return true
          const seen = new Set<string>()
          for (const c of colors) {
            const key = c.name.trim().toLowerCase()
            if (seen.has(key)) return false
            seen.add(key)
          }
          return true
        },
        { message: "Duplicate colour names are not allowed." }
      ),
    packOptions: z
      .array(packOptionSchema)
      .optional()
      .refine(
        (packs) => {
          if (!packs) return true
          const seen = new Set<number>()
          for (const p of packs) {
            if (seen.has(p.quantity)) return false
            seen.add(p.quantity)
          }
          return true
        },
        { message: "Duplicate pack quantities are not allowed." }
      ),
  })
  .refine(
    (data) => {
      if (
        data.price != null &&
        data.discountPrice != null &&
        data.discountPrice > data.price
      ) {
        return false
      }
      return true
    },
    {
      message: "Discounted price cannot be greater than the regular price.",
      path: ["discountPrice"],
    }
  )

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  const { productId } = await params
  invalidateProductsCache()
  const product = await getProductById(productId)
  if (!product) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 })
  }

  return NextResponse.json({ success: true, product })
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ productId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  const { productId } = await params
  invalidateProductsCache()
  const existing = await getProductById(productId)
  if (!existing) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 })
  }

  try {
    const body = await request.json()
    const parsed = updateProductSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed" },
        { status: 400 }
      )
    }

    const data = parsed.data

    const resolvedPrice = data.price ?? existing.price
    const resolvedDiscount =
      data.discountPrice !== undefined ? data.discountPrice : existing.discountPrice

    if (
      resolvedDiscount != null &&
      resolvedDiscount > 0 &&
      resolvedDiscount > resolvedPrice
    ) {
      return NextResponse.json(
        {
          error: "Discounted price cannot be greater than the regular price.",
        },
        { status: 400 }
      )
    }

    // Automatically synchronize primary image if additionalImages changed
    let primaryImage = data.primaryImage
    if (!primaryImage && data.additionalImages && data.additionalImages.length > 0) {
      const primaryItem = data.additionalImages.find((img) => img.isPrimary) || data.additionalImages[0]
      primaryImage = primaryItem.url
    }

    // Calculate Active Stock & Passive Stock consistently (never allow manager form to overwrite reserved qty)
    const oldPassiveStock = Math.max(0, existing.stock ?? 0)
    const oldActiveStock = Math.max(0, existing.activeStock ?? oldPassiveStock)
    const reservedQty = Math.max(0, oldActiveStock - oldPassiveStock)

    const nextActiveStock =
      data.activeStock !== undefined
        ? Math.max(0, data.activeStock)
        : existing.activeStock !== undefined
          ? oldActiveStock
          : data.stock !== undefined
            ? Math.max(0, data.stock)
            : oldActiveStock

    const nextPassiveStock =
      data.activeStock !== undefined
        ? Math.max(0, nextActiveStock - reservedQty)
        : existing.activeStock !== undefined
          ? oldPassiveStock
          : data.stock !== undefined
            ? Math.max(0, data.stock)
            : oldPassiveStock

    // Recompute colour-level Passive Stock when colour Active Stock is updated
    const existingColors = Array.isArray(existing.colors) ? existing.colors : []
    const nextColors = data.colors
      ? data.colors.map((c) => {
          const prevColor = existingColors.find(
            (ec) => ec.id === c.id || ec.name.trim().toLowerCase() === c.name.trim().toLowerCase()
          )
          const oldColPassive = prevColor?.stock != null ? Math.max(0, prevColor.stock) : null
          const oldColActive =
            prevColor?.activeStock != null
              ? Math.max(0, prevColor.activeStock)
              : oldColPassive

          const colActiveInput = c.activeStock !== undefined ? c.activeStock : c.stock
          if (colActiveInput == null) {
            return { ...c, activeStock: null, stock: null }
          }
          const colReserved =
            oldColActive != null && oldColPassive != null
              ? Math.max(0, oldColActive - oldColPassive)
              : 0
          const newColPassive = Math.max(0, colActiveInput - colReserved)
          return {
            ...c,
            activeStock: colActiveInput,
            stock: newColPassive,
          }
        })
      : undefined

    const existingReviews = Array.isArray(existing.reviews) ? existing.reviews : []
    const existingByReviewId = new Map(existingReviews.map((r) => [r.id, r]))
    const nextReviews = data.reviews
      ? data.reviews.map((rev) => {
          const prev = existingByReviewId.get(rev.id)
          const resolvedOrderId = rev.orderId || prev?.orderId
          return {
            ...rev,
            productId: rev.productId || prev?.productId || existing.productId || existing.id,
            customerId: rev.customerId || prev?.customerId,
            reviewerEmail: rev.reviewerEmail || prev?.reviewerEmail,
            orderId: resolvedOrderId,
            verified: rev.verified ?? prev?.verified ?? Boolean(resolvedOrderId),
          }
        })
      : undefined

    // Recompute pack-level Passive Stock when pack Active Stock is updated
    const existingPacks = Array.isArray(existing.packOptions) ? existing.packOptions : []
    const nextPackOptions = data.packOptions
      ? [...data.packOptions]
          .sort((a, b) => a.quantity - b.quantity)
          .map((p) => {
            const prevPack = existingPacks.find(
              (ep) => ep.id === p.id || ep.quantity === p.quantity
            )
            const oldPackPassive = prevPack?.stock != null ? Math.max(0, prevPack.stock) : null
            const oldPackActive =
              prevPack?.activeStock != null
                ? Math.max(0, prevPack.activeStock)
                : oldPackPassive

            const packStatus = p.status ?? (p.available === false ? "Inactive" : "Active")
            const mrp = p.price
            const selling = p.discountPrice != null && p.discountPrice > 0 ? p.discountPrice : mrp
            if (selling > mrp) {
              throw new Error(`Pack "${p.label}": Selling Price cannot be greater than MRP.`)
            }
            const packIgstRate = p.igstRate ?? data.igstRate ?? existing.igstRate ?? 0
            const calc = calculatePackPricing({ mrp, sellingPrice: selling, igstRate: packIgstRate })
            if (calc.grossAmount < 0) {
              throw new Error(`Pack "${p.label}": Gross Amount (MRP - Selling Price - IGST) cannot be negative.`)
            }

            const packActiveInput = p.activeStock !== undefined ? p.activeStock : p.stock
            if (packActiveInput == null) {
              return {
                ...p,
                status: packStatus,
                available: packStatus === "Active",
                price: calc.mrp,
                discountPrice: calc.sellingPrice < calc.mrp ? calc.sellingPrice : null,
                igstRate: calc.igstRate,
                igstAmount: calc.igstAmount,
                grossAmount: calc.grossAmount,
                activeStock: null,
                stock: null,
              }
            }
            const packReserved =
              oldPackActive != null && oldPackPassive != null
                ? Math.max(0, oldPackActive - oldPackPassive)
                : 0
            const newPackPassive = Math.max(0, packActiveInput - packReserved)
            return {
              ...p,
              status: packStatus,
              available: packStatus === "Active",
              price: calc.mrp,
              discountPrice: calc.sellingPrice < calc.mrp ? calc.sellingPrice : null,
              igstRate: calc.igstRate,
              igstAmount: calc.igstAmount,
              grossAmount: calc.grossAmount,
              activeStock: packActiveInput,
              stock: newPackPassive,
            }
          })
      : undefined

    const primaryUpdatedPack = nextPackOptions
      ? nextPackOptions.find((p) => p.status !== "Inactive") || nextPackOptions[0]
      : undefined
    const resolvedIgstRate = primaryUpdatedPack?.igstRate ?? data.igstRate ?? existing.igstRate ?? 0
    const resolvedProductCalc = primaryUpdatedPack
      ? {
          igstAmount: primaryUpdatedPack.igstAmount ?? 0,
          grossAmount: primaryUpdatedPack.grossAmount ?? 0,
        }
      : calculatePackPricing({
          mrp: resolvedPrice,
          sellingPrice: resolvedDiscount != null && resolvedDiscount > 0 ? resolvedDiscount : resolvedPrice,
          igstRate: resolvedIgstRate,
        })
    if (resolvedProductCalc.grossAmount < 0) {
      return NextResponse.json(
        { error: "Gross Amount (MRP - Selling Price - IGST) cannot be negative." },
        { status: 400 }
      )
    }

    const updated = await updateProductById(productId, {
      ...data,
      activeStock: nextActiveStock,
      stock: nextPassiveStock,
      discountPrice: data.discountPrice === null ? null : (data.discountPrice ?? undefined),
      primaryImage: primaryImage ?? existing.primaryImage,
      imageUrl: primaryImage ?? existing.imageUrl,
      colors: nextColors,
      reviews: nextReviews,
      packOptions: nextPackOptions,
      igstRate: resolvedIgstRate,
      igstAmount: resolvedProductCalc.igstAmount,
      grossAmount: resolvedProductCalc.grossAmount,
    })

    if (!updated) {
      return NextResponse.json(
        { error: "Failed to update product in database" },
        { status: 500 }
      )
    }

    revalidatePath("/")
    revalidatePath("/products")
    revalidatePath("/wishlist")
    revalidatePath(`/products/${updated.handle}`)
    if (existing.handle && existing.handle !== updated.handle) {
      revalidatePath(`/products/${existing.handle}`)
    }

    return NextResponse.json({
      success: true,
      message: "Product updated successfully",
      product: updated,
    })
  } catch (err: any) {
    console.error("Update product error:", err)
    return NextResponse.json(
      { error: err.message || "Failed to update product" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ productId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  const { productId } = await params
  invalidateProductsCache()
  const existing = await getProductById(productId)
  if (!existing) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 })
  }

  const { searchParams } = new URL(request.url)
  const isHardDelete = searchParams.get("hard") === "true"

  // Prefer soft-delete (deactivate) to protect historical customer orders and reviews
  const success = await deleteProductById(productId, !isHardDelete)
  if (!success) {
    return NextResponse.json(
      { error: "Failed to remove product" },
      { status: 500 }
    )
  }

  revalidatePath("/")
  revalidatePath("/products")
  revalidatePath("/wishlist")
  if (existing.handle) {
    revalidatePath(`/products/${existing.handle}`)
  }

  return NextResponse.json({
    success: true,
    message: isHardDelete
      ? "Product permanently deleted"
      : "Product deactivated successfully",
  })
}

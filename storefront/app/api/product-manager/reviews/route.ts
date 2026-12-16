import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { getProductManagerSession } from "@/lib/pm-auth"
import {
  buildProductManagerReviewsData,
  getProductById,
  getProducts,
  invalidateProductsCache,
  updateProductById,
} from "@/lib/sheets"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const productId = searchParams.get("productId")?.trim() || undefined
    const ratingFilter = searchParams.get("rating")?.trim() || "all"
    const verifiedFilter = searchParams.get("verified")?.trim() || "all"
    const search = searchParams.get("search")?.trim().toLowerCase() || ""
    const { page, limit } = parsePaginationParams(searchParams, 10)

    invalidateProductsCache()
    const products = await getProducts(true)
    const payload = buildProductManagerReviewsData(products, productId)

    let filtered = sortByDateDesc(payload.reviews, (r) => r.createdAt)
    if (ratingFilter !== "all") {
      const targetRating = Number(ratingFilter)
      if (Number.isFinite(targetRating)) {
        filtered = filtered.filter((r) => r.rating === targetRating)
      }
    }
    if (verifiedFilter === "verified") {
      filtered = filtered.filter((r) => Boolean(r.verified))
    } else if (verifiedFilter === "curated") {
      filtered = filtered.filter((r) => !r.verified)
    }
    if (search) {
      filtered = filtered.filter(
        (r) =>
          (r.productName ?? "").toLowerCase().includes(search) ||
          (r.reviewerName ?? "").toLowerCase().includes(search) ||
          (r.reviewerEmail ?? "").toLowerCase().includes(search) ||
          (r.title ?? "").toLowerCase().includes(search) ||
          (r.description ?? "").toLowerCase().includes(search) ||
          (r.orderId ?? "").toLowerCase().includes(search)
      )
    }

    const { items: paginated, pagination } = paginateItems(filtered, page, limit)

    return NextResponse.json(
      {
        success: true,
        ...payload,
        reviews: paginated,
        pagination,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    )
  } catch (err: any) {
    console.error("Manager fetch reviews error:", err)
    return NextResponse.json(
      { error: err?.message || "Failed to fetch reviews from Google Sheets." },
      { status: 500 }
    )
  }
}

export async function DELETE(request: Request) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized access" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const productId = searchParams.get("productId")?.trim() || ""
    const reviewId = searchParams.get("reviewId")?.trim() || ""

    if (!productId || !reviewId) {
      return NextResponse.json(
        { error: "Both productId and reviewId are required." },
        { status: 400 }
      )
    }

    invalidateProductsCache()
    const product = await getProductById(productId)
    if (!product) {
      return NextResponse.json({ error: "Product not found." }, { status: 404 })
    }

    const existingReviews = Array.isArray(product.reviews) ? product.reviews : []
    const nextReviews = existingReviews.filter((r) => r.id !== reviewId)

    if (nextReviews.length === existingReviews.length) {
      return NextResponse.json({ error: "Review not found." }, { status: 404 })
    }

    const updated = await updateProductById(product.id, { reviews: nextReviews })
    if (!updated) {
      return NextResponse.json({ error: "Failed to remove review from Google Sheets." }, { status: 500 })
    }

    revalidatePath("/")
    revalidatePath("/products")
    if (product.handle) {
      revalidatePath(`/products/${product.handle}`)
    }

    return NextResponse.json({
      success: true,
      message: "Review deleted from Google Sheets.",
    })
  } catch (err: any) {
    console.error("Manager delete review error:", err)
    return NextResponse.json(
      { error: err?.message || "Failed to delete review." },
      { status: 500 }
    )
  }
}

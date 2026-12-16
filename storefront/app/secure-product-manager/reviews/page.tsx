import { redirect } from "next/navigation"
import { getProductManagerSession } from "@/lib/pm-auth"
import {
  buildProductManagerReviewsData,
  getProducts,
  invalidateProductsCache,
} from "@/lib/sheets"
import { paginateItems, sortByDateDesc } from "@/lib/pagination"
import ReviewsClient from "./ReviewsClient"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Product Reviews – CLASPO Product Manager",
}

export default async function ManagerReviewsPage() {
  const session = await getProductManagerSession()
  if (!session) {
    redirect("/secure-product-login?error=unauthorized")
  }

  invalidateProductsCache()
  const products = await getProducts(true)
  const fullPayload = buildProductManagerReviewsData(products)
  const sorted = sortByDateDesc(fullPayload.reviews, (r) => r.createdAt)
  const { items: paginatedReviews, pagination } = paginateItems(sorted, 1, 10)

  return (
    <ReviewsClient
      initialPayload={{ ...fullPayload, reviews: paginatedReviews }}
      initialPagination={pagination}
    />
  )
}

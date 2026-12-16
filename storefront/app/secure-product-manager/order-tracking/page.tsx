import { redirect } from "next/navigation"
import { getProductManagerSession } from "@/lib/pm-auth"
import { hasPMRole } from "@/lib/pm-roles"
import { getAllOrders, getProducts } from "@/lib/sheets"
import { paginateItems, sortByDateDesc } from "@/lib/pagination"
import OrderTrackingClient from "./OrderTrackingClient"

export const metadata = {
  title: "Order Processing Management – CLASPO Product Manager",
}

export default async function OrderTrackingPage() {
  const session = await getProductManagerSession()
  if (
    !session ||
    !hasPMRole(session.roles, ["order_status_manager", "return_cancel_manager", "refund_manager"])
  ) {
    redirect("/secure-product-manager")
  }

  const [allOrders, products] = await Promise.all([
    getAllOrders(),
    getProducts(true),
  ])

  const sorted = sortByDateDesc(allOrders, (o) => o.createdAt)
  const initialStatusCounts: Record<string, number> = {}
  for (const o of sorted) {
    const s = o.orderStatus || "Processing"
    initialStatusCounts[s] = (initialStatusCounts[s] || 0) + 1
  }

  const acceptedOrders = sorted.filter((o) => o.orderStatus === "Accepted")
  const { items: initialOrders, pagination: initialPagination } = paginateItems(acceptedOrders, 1, 10)

  return (
    <OrderTrackingClient
      initialOrders={initialOrders}
      initialPagination={initialPagination}
      initialStatusCounts={initialStatusCounts}
      products={products}
    />
  )
}

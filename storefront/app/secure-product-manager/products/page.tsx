import { getProducts, getProductMetrics, invalidateProductsCache } from "@/lib/sheets"
import DashboardClient from "../DashboardClient"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "All Products – CLASPO Product Manager",
}

export default async function AllProductsPage() {
  invalidateProductsCache()
  const metrics = await getProductMetrics()
  const products = await getProducts(true)

  return (
    <DashboardClient
      initialMetrics={metrics}
      initialProducts={products}
    />
  )
}

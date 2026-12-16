import { getTodayBusinessAnalytics } from "@/lib/sheets"
import AnalyticsDashboardClient from "./AnalyticsDashboardClient"

export const dynamic = "force-dynamic"

export default async function ProductManagerHomePage() {
  const initialAnalytics = await getTodayBusinessAnalytics(true)

  return <AnalyticsDashboardClient initialAnalytics={initialAnalytics} />
}

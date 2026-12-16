import { redirect } from "next/navigation"
import { getProductManagerSession } from "@/lib/pm-auth"
import { canAccessPMPath } from "@/lib/pm-roles"
import { getOrderStatusCountsFromSheet } from "@/lib/sheets"
import "@/styles/product-manager.css"
import PmSidebar from "./PmSidebar"
import PmNotificationBell from "./PmNotificationBell"

export const metadata = {
  title: "CLASPO Product Management Portal",
  robots: {
    index: false,
    follow: false,
  },
}

export default async function SecureProductManagerLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await getProductManagerSession()

  if (!session) {
    redirect("/secure-product-login?error=unauthorized")
  }

  const canViewOrders = canAccessPMPath(session.roles, "/secure-product-manager/order-tracking")
  const initialProcessingCount = canViewOrders
    ? ((await getOrderStatusCountsFromSheet().catch(() => ({} as Record<string, number>)))["Accepted"] ?? 0)
    : 0

  return (
    <div className="pm-portal-shell">
      <PmSidebar
        userEmail={session.email}
        userRoles={session.roles}
        initialProcessingCount={initialProcessingCount}
      />

      {/* ── Main Work Area ── */}
      <div className="pm-container">
        <div className="pm-desktop-notif-bar">
          <PmNotificationBell variant="desktop" />
        </div>
        {children}
      </div>
    </div>
  )
}

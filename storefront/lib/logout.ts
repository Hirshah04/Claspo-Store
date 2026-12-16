import { signOut } from "next-auth/react"
import { broadcastCustomerLogout } from "@/lib/device-activity"
import { clearCustomerNavigation } from "@/lib/navigation-history"

function clearSessionTempCaches(): void {
  if (typeof window === "undefined") return
  try {
    clearCustomerNavigation()
    sessionStorage.removeItem("invoice_token")
    sessionStorage.removeItem("claspo_delivery_pincode")
    localStorage.removeItem("claspo_delivery_pincode")
    localStorage.removeItem("clientStore_savedInfo")
  } catch {}
}

/**
 * Performs a clean customer logout:
 * 1. Clears the customer's local browsing activity cache from IndexedDB on this device.
 * 2. Clears temporary session/navigation/checkout cache keys so another session cannot see them.
 * 3. Emits a cross-tab synchronization event via BroadcastChannel & LocalStorage so all open tabs clear their local cache.
 * 4. Does NOT delete Google Sheets activity records.
 * 5. Calls NextAuth signOut to invalidate session and redirect to login.
 */
export async function customerSignOut(options?: {
  userId?: string
  callbackUrl?: string
}): Promise<void> {
  const { userId, callbackUrl = "/login" } = options || {}

  try {
    clearSessionTempCaches()
    // Clear local device cache & notify all other open tabs
    await broadcastCustomerLogout(userId)
  } catch (err) {
    console.error("Error clearing local device activity during logout:", err)
  }

  // Complete NextAuth signout
  await signOut({ callbackUrl })
}

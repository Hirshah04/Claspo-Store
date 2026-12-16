/**
 * Client-Side Device Activity Tracker (IndexedDB)
 *
 * Implements local-only storage for ordinary customer browsing activities:
 * - Home page opened
 * - Product listing opened
 * - Product detail viewed
 * - Cart page opened
 * - Wishlist page opened
 * - Profile page opened
 * - Checkout page opened
 * - Page navigation
 *
 * Requirements:
 * - Stored strictly on device in IndexedDB.
 * - NEVER stored in Google Sheets or backend databases.
 * - NEVER uses or creates a .json file.
 * - Isolated per customer account.
 * - Capped storage limit (prunes oldest records beyond limit).
 * - Cross-tab logout synchronization via BroadcastChannel & StorageEvent.
 */

export type DeviceActivityType =
  | "OPENED_HOME"
  | "OPENED_CATALOG"
  | "VIEWED_PRODUCT_DETAIL"
  | "OPENED_CART"
  | "OPENED_WISHLIST"
  | "OPENED_PROFILE"
  | "OPENED_CHECKOUT"
  | "PAGE_NAVIGATION"

export interface DeviceActivityRecord {
  id: string
  userId: string
  activityType: DeviceActivityType
  route: string
  timestamp: string
  metadata?: Record<string, string | number | boolean | null | undefined>
}

const DB_NAME = "claspo_device_activity_db"
const DB_VERSION = 1
const STORE_NAME = "device_activities"
const MAX_ENTRIES_PER_USER = 100
const SYNC_CHANNEL_NAME = "claspo_activity_sync_channel"
const STORAGE_LOGOUT_KEY = "claspo_logout_event_timestamp"

// In-memory fallback if IndexedDB is blocked/unavailable
const memoryFallback = new Map<string, DeviceActivityRecord[]>()

// Deduplication cache: prevents duplicate events within 1500ms
let lastLoggedKey = ""
let lastLoggedTimestamp = 0

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined"
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowser()) {
      return reject(new Error("IndexedDB is not available in non-browser environment"))
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" })
        store.createIndex("userId", "userId", { unique: false })
        store.createIndex("timestamp", "timestamp", { unique: false })
        store.createIndex("user_timestamp", ["userId", "timestamp"], { unique: false })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error("Failed to open IndexedDB"))
  })
}

/**
 * Record an ordinary browsing activity locally in IndexedDB
 */
export async function recordDeviceActivity(
  activityType: DeviceActivityType,
  route: string,
  metadata?: Record<string, string | number | boolean | null | undefined>,
  userId = "guest"
): Promise<DeviceActivityRecord | null> {
  if (typeof window === "undefined") return null

  const cleanRoute = (route || "/").split("?")[0]
  const dedupKey = `${userId}:${activityType}:${cleanRoute}`
  const now = Date.now()

  // Prevent duplicate events within 1500ms
  if (dedupKey === lastLoggedKey && now - lastLoggedTimestamp < 1500) {
    return null
  }
  lastLoggedKey = dedupKey
  lastLoggedTimestamp = now

  const record: DeviceActivityRecord = {
    id: `dev_${now}_${Math.random().toString(36).substring(2, 8)}`,
    userId: userId || "guest",
    activityType,
    route,
    timestamp: new Date(now).toISOString(),
    metadata: metadata || {},
  }

  try {
    const db = await openDatabase()
    const tx = db.transaction(STORE_NAME, "readwrite")
    const store = tx.objectStore(STORE_NAME)

    store.add(record)

    tx.oncomplete = async () => {
      // Enforce storage limit per user
      await pruneDeviceActivities(record.userId).catch(() => {})
    }

    return record
  } catch {
    // Graceful fallback to memory store if IndexedDB throws
    const current = memoryFallback.get(record.userId) || []
    current.unshift(record)
    if (current.length > MAX_ENTRIES_PER_USER) {
      current.pop()
    }
    memoryFallback.set(record.userId, current)
    return record
  }
}

/**
 * Prune oldest activities for a user to maintain reasonable retention limits
 */
async function pruneDeviceActivities(userId: string): Promise<void> {
  try {
    const db = await openDatabase()
    const tx = db.transaction(STORE_NAME, "readwrite")
    const store = tx.objectStore(STORE_NAME)
    const index = store.index("userId")
    const request = index.getAll(userId)

    request.onsuccess = () => {
      const records = (request.result as DeviceActivityRecord[]) || []
      if (records.length > MAX_ENTRIES_PER_USER) {
        // Sort ascending by timestamp (oldest first)
        records.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
        const excess = records.length - MAX_ENTRIES_PER_USER
        const toDelete = records.slice(0, excess)
        for (const item of toDelete) {
          store.delete(item.id)
        }
      }
    }
  } catch {
    // Ignore pruning errors
  }
}

/**
 * Retrieve ordinary browsing activities for a specific user
 */
export async function getDeviceActivities(userId = "guest"): Promise<DeviceActivityRecord[]> {
  if (!isBrowser()) {
    return memoryFallback.get(userId) || []
  }

  try {
    const db = await openDatabase()
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const store = tx.objectStore(STORE_NAME)
      const index = store.index("userId")
      const request = index.getAll(userId)

      request.onsuccess = () => {
        const records = (request.result as DeviceActivityRecord[]) || []
        // Return latest first
        records.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        resolve(records)
      }

      request.onerror = () => {
        resolve(memoryFallback.get(userId) || [])
      }
    })
  } catch {
    return memoryFallback.get(userId) || []
  }
}

/**
 * Clear local browsing activities from device (e.g. on customer logout)
 */
export async function clearDeviceActivities(userId?: string): Promise<void> {
  if (userId) {
    memoryFallback.delete(userId)
  } else {
    memoryFallback.clear()
  }

  if (!isBrowser()) return

  try {
    const db = await openDatabase()
    const tx = db.transaction(STORE_NAME, "readwrite")
    const store = tx.objectStore(STORE_NAME)

    if (userId) {
      const index = store.index("userId")
      const request = index.getAll(userId)
      request.onsuccess = () => {
        const records = (request.result as DeviceActivityRecord[]) || []
        for (const record of records) {
          store.delete(record.id)
        }
      }
    } else {
      store.clear()
    }
  } catch {
    // Ignore clear errors
  }
}

/**
 * Setup cross-tab sync listener to clear local cache when any tab logs out
 */
export function setupCrossTabLogoutListener(onLogout?: () => void): () => void {
  if (typeof window === "undefined") return () => {}

  const clearTabSessionKeys = () => {
    try {
      sessionStorage.removeItem("claspo_customer_nav_history")
      sessionStorage.removeItem("invoice_token")
      sessionStorage.removeItem("claspo_delivery_pincode")
      localStorage.removeItem("claspo_delivery_pincode")
      localStorage.removeItem("clientStore_savedInfo")
    } catch {}
  }

  let channel: BroadcastChannel | null = null
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME)
      channel.onmessage = (event) => {
        if (event?.data?.type === "CLASPO_CUSTOMER_LOGOUT") {
          void clearDeviceActivities(event.data.userId)
          clearTabSessionKeys()
          if (onLogout) onLogout()
        }
      }
    }
  } catch {
    channel = null
  }

  const storageHandler = (e: StorageEvent) => {
    if (e.key === STORAGE_LOGOUT_KEY && e.newValue) {
      try {
        const data = JSON.parse(e.newValue)
        void clearDeviceActivities(data.userId)
        clearTabSessionKeys()
        if (onLogout) onLogout()
      } catch {
        void clearDeviceActivities()
        clearTabSessionKeys()
      }
    }
  }

  window.addEventListener("storage", storageHandler)

  return () => {
    if (channel) {
      channel.close()
    }
    window.removeEventListener("storage", storageHandler)
  }
}

/**
 * Trigger logout cleanup and notify other tabs
 */
export async function broadcastCustomerLogout(userId?: string): Promise<void> {
  // 1. Clear this tab's device activity cache
  await clearDeviceActivities(userId)

  // 2. Broadcast to other open tabs via BroadcastChannel
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(SYNC_CHANNEL_NAME)
      channel.postMessage({ type: "CLASPO_CUSTOMER_LOGOUT", userId, timestamp: Date.now() })
      channel.close()
    }
  } catch {
    // BroadcastChannel unsupported
  }

  // 3. Fallback broadcast via localStorage event
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        STORAGE_LOGOUT_KEY,
        JSON.stringify({ userId: userId || "", timestamp: Date.now() })
      )
    }
  } catch {
    // LocalStorage unavailable
  }
}

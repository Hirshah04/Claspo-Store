"use client"

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import { useSession } from "next-auth/react"

// ── Types ─────────────────────────────────────────────────────────────────────
export interface CartSelectedColor {
  id?: string
  name: string
  hex: string
}

export interface CartSelectedPack {
  id: string
  quantity: number
  label: string
  price: number
  discountPrice?: number | null
}

export interface CartItem {
  id: string         // product handle or id
  productId?: string // immutable Google Sheets productId (prod_...)
  name: string
  price: number      // effective selling price in INR
  regularPrice?: number
  discountPrice?: number | null
  quantity: number
  imageUrl: string
  category: string
  stock?: number
  inStock?: boolean
  selectedColor?: CartSelectedColor | null
  selectedPack?: CartSelectedPack | null
  unavailableReason?: "deleted" | "inactive" | "out_of_stock" | "color_unavailable" | "pack_unavailable" | null
}

export interface CartPriceChange {
  id: string
  productId: string
  name: string
  previousPrice: number
  newPrice: number
}

export interface CartStockAdjustment {
  id: string
  name: string
  previousQty: number
  newQty: number
}

interface CartContextValue {
  items: CartItem[]
  loading: boolean
  syncing: boolean
  totalItems: number
  subtotal: number
  priceChanges: CartPriceChange[]
  stockAdjustments: CartStockAdjustment[]
  hasUnavailableItems: boolean
  priceChangeConfirmed: boolean
  confirmPriceChanges: () => void
  syncCart: () => Promise<void>
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => void
  removeItem: (id: string, colorName?: string | null, packKey?: string | null) => void
  updateQuantity: (id: string, quantity: number, colorName?: string | null, packKey?: string | null) => void
  clearCart: () => void
}

// ── Context ───────────────────────────────────────────────────────────────────
const CartContext = createContext<CartContextValue | null>(null)

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error("useCart must be used inside CartProvider")
  return ctx
}

function normalizeColorKey(colorName?: string | null): string {
  return (colorName || "").trim().toLowerCase()
}

function normalizePackKey(pack?: Pick<CartSelectedPack, "id" | "quantity" | "label"> | string | null): string {
  if (!pack) return ""
  if (typeof pack === "string") return pack.trim().toLowerCase()
  return `${pack.id || ""}_${pack.quantity || ""}`.toLowerCase()
}

function sameCartItem(
  a: Pick<CartItem, "id" | "productId" | "selectedColor" | "selectedPack">,
  b: Pick<CartItem, "id" | "productId" | "selectedColor" | "selectedPack">
): boolean {
  const productMatches =
    a.productId && b.productId ? a.productId === b.productId : a.id === b.id
  if (!productMatches) return false
  if (normalizeColorKey(a.selectedColor?.name) !== normalizeColorKey(b.selectedColor?.name)) {
    return false
  }
  return normalizePackKey(a.selectedPack) === normalizePackKey(b.selectedPack)
}

// ── Provider ──────────────────────────────────────────────────────────────────
export function CartProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession()
  const [items, setItems] = useState<CartItem[]>([])
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [priceChanges, setPriceChanges] = useState<CartPriceChange[]>([])
  const [stockAdjustments, setStockAdjustments] = useState<CartStockAdjustment[]>([])
  const [priceChangeConfirmed, setPriceChangeConfirmed] = useState(true)
  const isInitialLoad = useRef(true)
  const itemsRef = useRef<CartItem[]>([])
  itemsRef.current = items

  const userId = (session?.user as any)?.id || session?.user?.email || null
  const userCartKey = userId ? `claspo_cart_${userId}` : null

  const syncWithServer = useCallback(async (sourceItems?: CartItem[]) => {
    const target = sourceItems ?? itemsRef.current
    if (!target || target.length === 0) {
      setPriceChanges([])
      setStockAdjustments([])
      setPriceChangeConfirmed(true)
      return
    }

    setSyncing(true)
    try {
      const res = await fetch("/api/cart/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: target.map((i) => ({
            id: i.id,
            productId: i.productId,
            price: i.price,
            quantity: i.quantity,
            selectedColor: i.selectedColor ?? null,
            selectedPack: i.selectedPack ?? null,
          })),
        }),
      })
      if (!res.ok) return

      const data = await res.json()
      if (!Array.isArray(data.items)) return

      const detectedPriceChanges: CartPriceChange[] = []
      const detectedStockAdjustments: CartStockAdjustment[] = []

      const updated: CartItem[] = target.map((existing, idx) => {
        const existingColorKey = normalizeColorKey(existing.selectedColor?.name)
        const existingPackKey = normalizePackKey(existing.selectedPack)
        const match =
          data.items[idx] ??
          data.items.find(
            (s: any) =>
              ((existing.productId && s.productId === existing.productId) ||
                s.legacyId === existing.id ||
                s.id === existing.id) &&
              normalizeColorKey(s.selectedColor?.name) === existingColorKey &&
              normalizePackKey(s.selectedPack) === existingPackKey
          )
        if (!match) return existing

        if (match.priceChanged && match.found) {
          detectedPriceChanges.push({
            id: match.id,
            productId: match.productId,
            name: match.name || existing.name,
            previousPrice: match.previousPrice,
            newPrice: match.newPrice,
          })
        }

        if (match.stockAdjusted) {
          detectedStockAdjustments.push({
            id: match.id,
            name: match.name || existing.name,
            previousQty: existing.quantity,
            newQty: match.adjustedQuantity,
          })
        }

        if (!match.found) {
          return {
            ...existing,
            inStock: false,
            stock: 0,
            unavailableReason: "deleted",
          }
        }

        return {
          ...existing,
          id: match.id,
          productId: match.productId,
          name: match.name,
          category: match.category,
          imageUrl: match.imageUrl || existing.imageUrl,
          regularPrice: match.regularPrice,
          discountPrice: match.discountPrice,
          price: match.price,
          stock: match.stock,
          inStock: match.available,
          selectedColor: match.selectedColor !== undefined ? match.selectedColor : existing.selectedColor,
          selectedPack: match.selectedPack !== undefined ? match.selectedPack : existing.selectedPack,
          unavailableReason: match.unavailableReason ?? null,
          quantity: match.stockAdjusted ? match.adjustedQuantity : existing.quantity,
        }
      })

      setItems(updated)
      if (detectedPriceChanges.length > 0) {
        setPriceChanges(detectedPriceChanges)
        setPriceChangeConfirmed(false)
      }
      if (detectedStockAdjustments.length > 0) {
        setStockAdjustments(detectedStockAdjustments)
      }
    } catch {
      // Keep existing items if offline
    } finally {
      setSyncing(false)
    }
  }, [])

  // Hydrate cart when authentication status changes
  useEffect(() => {
    if (status === "loading") {
      setLoading(true)
      return
    }

    if (status === "authenticated" && userCartKey) {
      try {
        let loadedItems: CartItem[] = []
        const saved = localStorage.getItem(userCartKey)
        if (saved) {
          loadedItems = JSON.parse(saved)
          if (!Array.isArray(loadedItems)) loadedItems = []
        }

        const legacyGuest = localStorage.getItem("cs_cart_v2") || localStorage.getItem("claspo_cart_guest")
        if (legacyGuest) {
          try {
            const guestItems: CartItem[] = JSON.parse(legacyGuest)
            if (Array.isArray(guestItems) && guestItems.length > 0) {
              const merged = [...loadedItems]
              for (const gItem of guestItems) {
                const idx = merged.findIndex((i) => sameCartItem(i, gItem))
                if (idx >= 0) {
                  merged[idx] = { ...merged[idx], quantity: Math.max(merged[idx].quantity, gItem.quantity) }
                } else {
                  merged.push(gItem)
                }
              }
              loadedItems = merged
              localStorage.setItem(userCartKey, JSON.stringify(merged))
            }
          } catch {
            // ignore corrupt legacy data
          } finally {
            localStorage.removeItem("cs_cart_v2")
            localStorage.removeItem("claspo_cart_guest")
          }
        }

        setItems(loadedItems)
        if (loadedItems.length > 0) {
          void syncWithServer(loadedItems)
        }
      } catch {
        setItems([])
      } finally {
        setLoading(false)
        isInitialLoad.current = false
      }
    } else {
      setItems([])
      setPriceChanges([])
      setStockAdjustments([])
      setPriceChangeConfirmed(true)
      setLoading(false)
      isInitialLoad.current = false
    }
  }, [status, userCartKey, syncWithServer])

  // Persist to user-scoped localStorage on every cart change (only when authenticated)
  useEffect(() => {
    if (isInitialLoad.current || status !== "authenticated" || !userCartKey) {
      return
    }
    try {
      localStorage.setItem(userCartKey, JSON.stringify(items))
    } catch {
      // ignore storage errors
    }
  }, [items, status, userCartKey])

  const addItem = useCallback((product: Omit<CartItem, "quantity">, quantity = 1) => {
    setItems((prev) => {
      const existing = prev.find((i) => sameCartItem(i, product))
      if (existing) {
        const nextQty =
          product.stock != null && product.stock > 0
            ? Math.min(existing.quantity + quantity, product.stock)
            : existing.quantity + quantity
        return prev.map((i) =>
          sameCartItem(i, product) ? { ...i, ...product, quantity: nextQty } : i
        )
      }
      const initialQty =
        product.stock != null && product.stock > 0
          ? Math.min(quantity, product.stock)
          : quantity
      return [...prev, { ...product, quantity: initialQty }]
    })

    // Log important business activity to server / Google Sheets when authenticated
    if (status === "authenticated") {
      fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityType: "CART_ADD",
          description: `Added ${product.name} (Qty: ${quantity}) to cart`,
          productId: product.productId || product.id,
          productName: product.name,
        }),
      }).catch(() => {})
    }
  }, [status])

  const removeItem = useCallback((id: string, colorName?: string | null, packKey?: string | null) => {
    const targetColorKey = normalizeColorKey(colorName)
    const matchesRemoval = (i: CartItem) => {
      const matchesId = i.id === id || i.productId === id
      if (!matchesId) return false
      if (colorName !== undefined && normalizeColorKey(i.selectedColor?.name) !== targetColorKey) {
        return false
      }
      if (packKey !== undefined && normalizePackKey(i.selectedPack) !== normalizePackKey(packKey)) {
        return false
      }
      return true
    }

    const removedItem = itemsRef.current.find(matchesRemoval)
    if (!removedItem) return

    setItems((prev) => prev.filter((i) => !matchesRemoval(i)))
    setPriceChanges((prev) => prev.filter((c) => c.id !== id && c.productId !== id))

    // Log important business activity to server / Google Sheets when authenticated
    if (status === "authenticated") {
      fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityType: "CART_REMOVE",
          description: `Removed ${removedItem.name} (Qty: ${removedItem.quantity}) from cart`,
          productId: removedItem.productId || removedItem.id,
          productName: removedItem.name,
          idempotencyKey: `CART_REMOVE:${id}:${Date.now()}`,
        }),
      }).catch(() => {})
    }
  }, [status])

  const updateQuantity = useCallback((id: string, quantity: number, colorName?: string | null, packKey?: string | null) => {
    const targetColorKey = normalizeColorKey(colorName)
    const matchesTarget = (i: CartItem) => {
      const matchesId = i.id === id || i.productId === id
      if (!matchesId) return false
      if (colorName !== undefined && normalizeColorKey(i.selectedColor?.name) !== targetColorKey) {
        return false
      }
      if (packKey !== undefined && normalizePackKey(i.selectedPack) !== normalizePackKey(packKey)) {
        return false
      }
      return true
    }

    const existing = itemsRef.current.find(matchesTarget)

    if (quantity < 1) {
      setItems((prev) => prev.filter((i) => !matchesTarget(i)))
      if (status === "authenticated" && existing) {
        fetch("/api/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activityType: "CART_REMOVE",
            description: `Removed ${existing.name} (Qty: ${existing.quantity}) from cart`,
            productId: existing.productId || existing.id,
            productName: existing.name,
            idempotencyKey: `CART_REMOVE:${id}:${Date.now()}`,
          }),
        }).catch(() => {})
      }
    } else {
      const cappedNext =
        existing?.stock != null && existing.stock > 0 ? Math.min(quantity, existing.stock) : quantity
      setItems((prev) =>
        prev.map((i) => {
          if (!matchesTarget(i)) return i
          const capped = i.stock != null && i.stock > 0 ? Math.min(quantity, i.stock) : quantity
          return { ...i, quantity: capped }
        })
      )
      if (status === "authenticated" && existing && cappedNext !== existing.quantity) {
        const diff = cappedNext - existing.quantity
        const activityType = diff > 0 ? "CART_ADD" : "CART_REMOVE"
        const absDiff = Math.abs(diff)
        fetch("/api/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activityType,
            description: `${diff > 0 ? "Added" : "Removed"} ${existing.name} (Qty: ${absDiff}) ${diff > 0 ? "to" : "from"} cart`,
            productId: existing.productId || existing.id,
            productName: existing.name,
            idempotencyKey: `${activityType}:${id}:${Date.now()}`,
          }),
        }).catch(() => {})
      }
    }
  }, [status])

  const clearCart = useCallback(() => {
    setItems([])
    setPriceChanges([])
    setStockAdjustments([])
    setPriceChangeConfirmed(true)
    if (userCartKey) {
      try {
        localStorage.removeItem(userCartKey)
      } catch {
        // ignore
      }
    }
  }, [userCartKey])

  const confirmPriceChanges = useCallback(() => {
    setPriceChangeConfirmed(true)
    setPriceChanges([])
    setStockAdjustments([])
  }, [])

  const syncCart = useCallback(async () => {
    await syncWithServer()
  }, [syncWithServer])

  const hasUnavailableItems = items.some(
    (i) => i.inStock === false || Boolean(i.unavailableReason)
  )
  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0)
  const subtotal = items
    .filter((i) => i.inStock !== false && !i.unavailableReason)
    .reduce((sum, i) => sum + i.price * i.quantity, 0)

  return (
    <CartContext.Provider
      value={{
        items,
        loading,
        syncing,
        totalItems,
        subtotal,
        priceChanges,
        stockAdjustments,
        hasUnavailableItems,
        priceChangeConfirmed,
        confirmPriceChanges,
        syncCart,
        addItem,
        removeItem,
        updateQuantity,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

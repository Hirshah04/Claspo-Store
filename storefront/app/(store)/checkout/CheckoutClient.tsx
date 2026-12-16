"use client"

/**
 * @file CheckoutClient.tsx
 * @description Manages the checkout form, user input validation, and Razorpay payment integration.
 * 
 * Logic Highlights:
 * 1. Zod Validation: Ensures all fields (firstName, email, etc.) are properly filled before submission.
 * 2. Local Storage (Save Info): Allows users to save their address for future checkouts via localStorage.
 * 3. Razorpay Integration: Instead of trusting the cart prices from the frontend (which can be manipulated), 
 *    it sends only the product IDs (handles) and quantities to the server. The server fetches the real 
 *    prices from Google Sheets and creates a secure Razorpay order.
 */

import { useState, useCallback, useEffect, useRef, useMemo } from "react"
import type { ChangeEvent, FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { z } from "zod"
import { useCart, type CartItem, type CartPriceChange } from "@/context/cart-context"
import { formatPrice } from "@/lib/format"
import { CHECKOUT_PHONE_REGEX, sanitizePhoneDigits } from "@/lib/sanitize"
import { isValidGstin, sanitizeGstin } from "@/lib/gst-invoice"
import { calculateCouponDiscount } from "@/lib/coupons"
import Script from "next/script"
import BackButton from "@/components/BackButton"
import ClaspoLoader from "@/components/ClaspoLoader"
import FreeShippingBanner from "@/components/FreeShippingBanner"

declare global {
  interface Window {
    Razorpay: new (options: RazorpayOptions) => RazorpayInstance
  }
}

interface RazorpayOptions {
  key: string
  amount: number
  currency: string
  name: string
  description?: string
  order_id?: string
  handler: (response: RazorpayResponse) => void | Promise<void>
  prefill?: { name?: string; email?: string; contact?: string }
  theme?: { color?: string }
  modal?: { ondismiss?: () => void }
}
interface RazorpayInstance {
  open(): void
  on(event: string, callback: (response: any) => void): void
}
interface RazorpayResponse {
  razorpay_payment_id: string
  razorpay_order_id: string
  razorpay_signature: string
}

const loadRazorpayScript = (): Promise<boolean> => {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(false)
    if ((window as any).Razorpay) return resolve(true)

    const existing = document.querySelector('script[src*="checkout.razorpay.com"]')
    if (existing) {
      if ((window as any).Razorpay) return resolve(true)
      existing.addEventListener("load", () => resolve(true))
      existing.addEventListener("error", () => resolve(false))
      let attempts = 0
      const interval = setInterval(() => {
        attempts++
        if ((window as any).Razorpay) {
          clearInterval(interval)
          resolve(true)
        } else if (attempts > 30) {
          clearInterval(interval)
          resolve(false)
        }
      }, 100)
      return
    }

    const script = document.createElement("script")
    script.src = "https://checkout.razorpay.com/v1/checkout.js"
    script.async = true
    script.onload = () => resolve(true)
    script.onerror = () => resolve(false)
    document.body.appendChild(script)
  })
}

interface FormData {
  firstName: string
  lastName: string
  email: string
  phone: string
  address1: string
  city: string
  province: string
  postalCode: string
  gstNumber: string
}

const checkoutSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required.").max(50),
  lastName: z.string().trim().min(1, "Last name is required.").max(50),
  email: z.string().trim().email("Enter a valid email address.").max(254),
  phone: z
    .string()
    .trim()
    .regex(CHECKOUT_PHONE_REGEX, "Please enter a valid 10-digit phone number."),
  address1: z.string().trim().min(5, "Enter a complete address.").max(200),
  city: z.string().trim().min(2, "City is required.").max(100),
  province: z.string().trim().min(2, "State is required.").max(100),
  postalCode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit delivery PIN code."),
  gstNumber: z
    .string()
    .transform((v) => sanitizeGstin(v))
    .refine((v) => isValidGstin(v), {
      message: "Please enter a valid 15-character GSTIN (e.g. 24ABCDE1234F1Z5).",
    }),
})

const EMPTY_FORM: FormData = {
  firstName: "", lastName: "", email: "", phone: "",
  address1: "", city: "", province: "", postalCode: "",
  gstNumber: "",
}

export default function CheckoutClient() {
  const {
    items: cartItems,
    subtotal: cartSubtotal,
    clearCart,
    syncCart,
    syncing: cartSyncing,
    priceChanges: cartPriceChanges,
    hasUnavailableItems: cartHasUnavailableItems,
    priceChangeConfirmed: cartPriceChangeConfirmed,
    confirmPriceChanges: cartConfirmPriceChanges,
  } = useCart()
  const router = useRouter()
  const { data: session, status } = useSession()
  const [isDirectMode, setIsDirectMode] = useState(false)
  const [modeReady, setModeReady] = useState(false)
  const [directItems, setDirectItems] = useState<CartItem[]>([])
  const [directSyncing, setDirectSyncing] = useState(false)
  const [directPriceChanges, setDirectPriceChanges] = useState<CartPriceChange[]>([])
  const [directPriceChangeConfirmed, setDirectPriceChangeConfirmed] = useState(true)
  const directItemsRef = useRef<CartItem[]>([])
  directItemsRef.current = directItems

  const [form, setForm] = useState<FormData>(EMPTY_FORM)
  const [loading, setLoading] = useState(false)
  const [confirmingOrder, setConfirmingOrder] = useState(false)
  const isSubmitting = useRef(false)
  const phoneEditedRef = useRef(false)
  const [error, setError] = useState("")
  const [paymentNotice, setPaymentNotice] = useState<{
    type: "cancelled" | "failed"
    title: string
    message: string
  } | null>(null)
  const [phoneTouched, setPhoneTouched] = useState(false)
  const [gstTouched, setGstTouched] = useState(false)
  const [saveInfo, setSaveInfo] = useState(false)
  const [couponInput, setCouponInput] = useState("")
  const [appliedCoupon, setAppliedCoupon] = useState<{
    couponCode: string
    discountPercentage: number
  } | null>(null)
  const [couponLoading, setCouponLoading] = useState(false)
  const [couponError, setCouponError] = useState("")

  const sanitizedGst = sanitizeGstin(form.gstNumber)
  const gstError =
    gstTouched && sanitizedGst && !isValidGstin(sanitizedGst)
      ? "Please enter a valid 15-character GSTIN (e.g. 24ABCDE1234F1Z5)."
      : undefined

  // Delhivery Shipping Calculation State
  const [shippingCharge, setShippingCharge] = useState<number | null>(null)
  const [shippingLoading, setShippingLoading] = useState(false)
  const [shippingError, setShippingError] = useState<string | null>(null)
  const [shippingDetails, setShippingDetails] = useState<{
    chargeableWeightGrams?: number
    dimensions?: { length: number; width: number; height: number }
  } | null>(null)

  // CLASPO Wallet State
  const [walletBalance, setWalletBalance] = useState<number>(0)
  const [walletLoading, setWalletLoading] = useState<boolean>(false)
  const [useWallet, setUseWallet] = useState<boolean>(false)
  const [walletInputAmount, setWalletInputAmount] = useState<string>("")

  useEffect(() => {
    if (typeof window === "undefined") return
    const direct = new URLSearchParams(window.location.search).get("mode") === "direct"
    setIsDirectMode(direct)
    if (direct) {
      try {
        const raw = sessionStorage.getItem("claspo_direct_checkout")
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === "object" && parsed.id) {
            setDirectItems([parsed as CartItem])
          }
        }
      } catch {}
    }
    setModeReady(true)
  }, [])

  const syncDirectItems = useCallback(async () => {
    const target = directItemsRef.current
    if (!target || target.length === 0) {
      setDirectPriceChanges([])
      setDirectPriceChangeConfirmed(true)
      return
    }
    setDirectSyncing(true)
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

      const changes: CartPriceChange[] = []
      const updated: CartItem[] = target.map((existing, idx) => {
        const match = data.items[idx]
        if (!match) return existing
        if (match.priceChanged && match.found) {
          changes.push({
            id: match.id,
            productId: match.productId,
            name: match.name || existing.name,
            previousPrice: match.previousPrice,
            newPrice: match.newPrice,
          })
        }
        if (!match.found) {
          return { ...existing, inStock: false, stock: 0, unavailableReason: "deleted" }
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

      setDirectItems(updated)
      try {
        if (updated[0]) {
          sessionStorage.setItem("claspo_direct_checkout", JSON.stringify(updated[0]))
        }
      } catch {}
      if (changes.length > 0) {
        setDirectPriceChanges(changes)
        setDirectPriceChangeConfirmed(false)
      }
    } catch {
      // Keep existing direct item if offline
    } finally {
      setDirectSyncing(false)
    }
  }, [])

  const items = isDirectMode ? directItems : cartItems
  const subtotal = useMemo(
    () =>
      isDirectMode
        ? directItems.filter((i) => i.inStock !== false).reduce((sum, i) => sum + i.price * i.quantity, 0)
        : cartSubtotal,
    [cartSubtotal, directItems, isDirectMode]
  )
  const syncing = isDirectMode ? directSyncing : cartSyncing
  const priceChanges = isDirectMode ? directPriceChanges : cartPriceChanges
  const hasUnavailableItems = isDirectMode
    ? directItems.some((i) => i.inStock === false || Boolean(i.unavailableReason))
    : cartHasUnavailableItems
  const priceChangeConfirmed = isDirectMode ? directPriceChangeConfirmed : cartPriceChangeConfirmed
  const confirmPriceChanges = useCallback(() => {
    if (isDirectMode) {
      setDirectPriceChangeConfirmed(true)
    } else {
      cartConfirmPriceChanges()
    }
  }, [cartConfirmPriceChanges, isDirectMode])
  const syncActiveCheckout = useCallback(async () => {
    if (isDirectMode) {
      await syncDirectItems()
    } else {
      await syncCart()
    }
  }, [isDirectMode, syncCart, syncDirectItems])

  // Redirect to login if not authenticated, otherwise sync latest prices/stock
  useEffect(() => {
    if (!modeReady) return
    if (status === "unauthenticated") {
      const callbackPath = isDirectMode ? "/checkout?mode=direct" : "/checkout"
      router.push("/login?callbackUrl=" + encodeURIComponent(callbackPath) + "&message=" + encodeURIComponent("Please log in to your CLASPO account to complete checkout."))
    } else if (status === "authenticated") {
      void syncActiveCheckout()
    }
  }, [status, router, modeReady, isDirectMode, syncActiveCheckout])

  const userStorageScope = (session?.user as any)?.id || session?.user?.email?.toLowerCase() || null
  const savedInfoStorageKey = userStorageScope ? `claspo_saved_checkout_${userStorageScope}` : null

  // Load saved address or prefill from user session & prefill delivery pincode from Cart
  useEffect(() => {
    try {
      const savedPincode = sessionStorage.getItem("claspo_delivery_pincode") || localStorage.getItem("claspo_delivery_pincode") || ""
      const saved = savedInfoStorageKey ? localStorage.getItem(savedInfoStorageKey) : null
      // Clean up legacy unscoped saved checkout info so it never leaks across accounts
      if (localStorage.getItem("clientStore_savedInfo")) {
        localStorage.removeItem("clientStore_savedInfo")
      }
      if (saved) {
        const parsed = JSON.parse(saved)
        const savedPhone = sanitizePhoneDigits(String(parsed.phone || ""))
        setForm({
          ...parsed,
          phone: CHECKOUT_PHONE_REGEX.test(savedPhone) ? savedPhone : "",
          postalCode: parsed.postalCode || savedPincode,
        })
        setSaveInfo(true)
      } else {
        const fullName = session?.user?.name || ""
        const parts = fullName.trim().split(" ")
        setForm((prev) => ({
          ...prev,
          firstName: prev.firstName || parts[0] || "",
          lastName: prev.lastName || parts.slice(1).join(" ") || "",
          email: prev.email || session?.user?.email || "",
          postalCode: prev.postalCode || savedPincode,
        }))
      }
    } catch {}
  }, [session, savedInfoStorageKey])

  // Auto-fetch registered phone number and CLASPO Wallet balance from authenticated customer's profile
  useEffect(() => {
    if (status !== "authenticated") return
    let active = true
    fetch("/api/customer/profile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || phoneEditedRef.current) return
        const profilePhone = sanitizePhoneDigits(String(data.phoneNumber || ""))
        if (!CHECKOUT_PHONE_REGEX.test(profilePhone)) return
        setForm((prev) => {
          if (phoneEditedRef.current || CHECKOUT_PHONE_REGEX.test(prev.phone)) {
            return prev
          }
          return { ...prev, phone: profilePhone }
        })
      })
      .catch(() => {})

    setWalletLoading(true)
    fetch("/api/wallet", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return
        const bal = Math.max(0, Math.round((Number(data.availableBalance) || 0) * 100) / 100)
        setWalletBalance(bal)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setWalletLoading(false)
      })
    return () => {
      active = false
    }
  }, [status])

  // Live Delhivery rate calculation when a valid 6-digit PIN code is present
  useEffect(() => {
    const cleanPin = form.postalCode.trim()
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setShippingCharge(null)
      setShippingError(null)
      setShippingDetails(null)
      return
    }

    if (items.length === 0 || subtotal <= 0) {
      setShippingCharge(null)
      setShippingError(null)
      setShippingDetails(null)
      return
    }

    let active = true
    const timer = setTimeout(async () => {
      setShippingLoading(true)
      setShippingError(null)

      try {
        const res = await fetch("/api/shipping/calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pincode: cleanPin,
            couponCode: appliedCoupon?.couponCode,
            items: items.map((i) => ({
              productId: i.productId || i.id,
              handle: i.id,
              quantity: i.quantity,
              selectedPack: i.selectedPack
                ? { id: i.selectedPack.id, quantity: i.selectedPack.quantity, label: i.selectedPack.label }
                : null,
            })),
          }),
        })

        const data = await res.json()
        if (!active) return

        if (!res.ok || !data.success) {
          setShippingCharge(null)
          setShippingDetails(null)
          setShippingError(data.error || "Unable to calculate shipping charges. Please try again.")
        } else {
          setShippingCharge(data.shippingCharge)
          setShippingDetails({
            chargeableWeightGrams: data.chargeableWeightGrams,
            dimensions: data.dimensions,
          })
          setShippingError(null)
          if (data.city || data.state) {
            setForm((prev) => ({
              ...prev,
              city: data.city || prev.city,
              province: data.state || prev.province,
            }))
          }
          try {
            sessionStorage.setItem("claspo_delivery_pincode", cleanPin)
            localStorage.setItem("claspo_delivery_pincode", cleanPin)
          } catch {}
        }
      } catch {
        if (!active) return
        setShippingCharge(null)
        setShippingDetails(null)
        setShippingError("Unable to calculate shipping charges. Please try again.")
      } finally {
        if (active) setShippingLoading(false)
      }
    }, 400)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [form.postalCode, items, subtotal, appliedCoupon?.couponCode])



  const set = (field: keyof FormData) => (e: ChangeEvent<HTMLInputElement>) => {
    if (field === "phone") {
      phoneEditedRef.current = true
    }
    const value = field === "phone" ? sanitizePhoneDigits(e.target.value) : e.target.value
    setForm((f) => ({ ...f, [field]: value }))
  }

  const phoneError =
    form.phone.length > 0 && !CHECKOUT_PHONE_REGEX.test(form.phone)
      ? "Enter a valid 10-digit phone number (digits 0-9 only)."
      : phoneTouched && form.phone.length === 0
      ? "Phone number is required (10 digits)."
      : undefined

  const { discountAmount: couponDiscountAmount, discountedSubtotal } = useMemo(() => {
    if (!appliedCoupon) {
      return { discountAmount: 0, discountedSubtotal: subtotal }
    }
    return calculateCouponDiscount(subtotal, appliedCoupon.discountPercentage)
  }, [subtotal, appliedCoupon])

  const handleApplyCoupon = useCallback(async () => {
    const code = couponInput.trim().toUpperCase()
    if (!code) {
      setCouponError("Please enter a coupon code.")
      return
    }
    setCouponLoading(true)
    setCouponError("")
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ couponCode: code, subtotal }),
      })
      const data = await res.json()
      if (!res.ok || !data.valid) {
        setAppliedCoupon(null)
        setCouponError(data.error || "Invalid coupon code.")
      } else {
        setAppliedCoupon({
          couponCode: data.couponCode,
          discountPercentage: data.discountPercentage,
        })
        setCouponInput(data.couponCode)
        setCouponError("")
      }
    } catch {
      setCouponError("Unable to validate coupon right now. Please try again.")
    } finally {
      setCouponLoading(false)
    }
  }, [couponInput, subtotal])

  const handleRemoveCoupon = useCallback(() => {
    setAppliedCoupon(null)
    setCouponInput("")
    setCouponError("")
  }, [])

  const grossTotal = Math.round((discountedSubtotal + (shippingCharge ?? 0)) * 100) / 100
  const maxApplicableWallet = Math.max(0, Math.min(walletBalance, grossTotal))
  const parsedWalletInput = walletInputAmount.trim() === "" ? maxApplicableWallet : Number(walletInputAmount)
  const walletApplied =
    useWallet && walletBalance > 0
      ? Math.max(0, Math.min(Number.isFinite(parsedWalletInput) ? parsedWalletInput : maxApplicableWallet, maxApplicableWallet))
      : 0
  const cleanWalletApplied = Math.round(walletApplied * 100) / 100
  const payableTotal = Math.max(0, Math.round((grossTotal - cleanWalletApplied) * 100) / 100)

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()
      if (items.length === 0 || isSubmitting.current || syncing || hasUnavailableItems || !priceChangeConfirmed) return

      isSubmitting.current = true
      setLoading(true)
      setError("")
      setPaymentNotice(null)

      try {
        const parsed = checkoutSchema.safeParse(form)
        if (!parsed.success) {
          setPhoneTouched(true)
          setGstTouched(true)
          setError(parsed.error.issues[0]?.message ?? "Please check your details.")
          setLoading(false)
          isSubmitting.current = false
          return
        }

        const details = parsed.data

        if (savedInfoStorageKey) {
          if (saveInfo) {
            localStorage.setItem(savedInfoStorageKey, JSON.stringify(details))
          } else {
            localStorage.removeItem(savedInfoStorageKey)
          }
        }

        if (shippingLoading) {
          setError("Please wait while Delhivery shipping charges are calculated.")
          setLoading(false)
          isSubmitting.current = false
          return
        }

        if (shippingCharge === null || shippingError) {
          setError(shippingError || "Please enter a valid serviceable 6-digit delivery PIN code to calculate shipping.")
          setLoading(false)
          isSubmitting.current = false
          return
        }

        const fullShippingAddress = [
          details.address1,
          details.city,
          details.province,
          details.postalCode,
          "India",
        ]
          .filter(Boolean)
          .join(", ")

        const expectedTotal = payableTotal

        const res = await fetch("/api/razorpay/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            checkoutSource: isDirectMode ? "direct" : "cart",
            useWallet,
            walletAmountRequested: cleanWalletApplied,
            couponCode: appliedCoupon?.couponCode,
            customerName: `${details.firstName} ${details.lastName}`,
            email: details.email,
            deliveryPincode: details.postalCode,
            shippingAddress: fullShippingAddress,
            customerGstin: details.gstNumber || undefined,
            phoneNumber: details.phone,
            expectedTotal,
            // Send product IDs/handles + quantities so the server resolves
            // live prices, dimensions, and stock from Google Sheets.
            items: items.map((i) => ({
              handle: i.id,
              productId: i.productId,
              name: i.name,
              quantity: i.quantity,
              selectedColor: i.selectedColor ?? null,
              selectedPack: i.selectedPack
                ? { id: i.selectedPack.id, quantity: i.selectedPack.quantity, label: i.selectedPack.label }
                : null,
            })),
          }),
        })
        const data = await res.json()
        if (res.status === 409 && data.code === "PRICE_CHANGED") {
          await syncActiveCheckout()
          throw new Error(data.error || "Prices or wallet balance have changed. Please review your updated total.")
        }
        if (!res.ok) throw new Error(data.error || "Failed to initialize checkout")

        if (data.paidByWallet) {
          setConfirmingOrder(true)
          if (data.invoiceToken) {
            sessionStorage.setItem("invoice_token", data.invoiceToken)
          }
          await new Promise((resolve) => setTimeout(resolve, 1800))
          if (isDirectMode) {
            try {
              sessionStorage.removeItem("claspo_direct_checkout")
            } catch {}
            window.location.href = `/order-confirmed?payment_id=${data.paymentId}&mode=direct`
          } else {
            clearCart()
            window.location.href = `/order-confirmed?payment_id=${data.paymentId}`
          }
          return
        }

        const isLoaded = await loadRazorpayScript()
        if (!isLoaded) {
          throw new Error("Unable to load Razorpay payment gateway. Please check your internet connection.")
        }

        const options: RazorpayOptions = {
          key: data.keyId,
          amount: data.amount,
          currency: data.currency || "INR",
          name: "CLASPO",
          description: "Smart Home Solutions Order",
          order_id: data.orderId,
          prefill: {
            name: `${details.firstName} ${details.lastName}`,
            email: details.email,
            contact: details.phone || "",
          },
          theme: {
            color: "#F36B12",
          },
          handler: async function (response: RazorpayResponse) {
            try {
              setLoading(true)
              setConfirmingOrder(true)
              const [verifyRes] = await Promise.all([
                fetch("/api/razorpay/verify-payment", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature,
                    orderDetails: data.orderDetails,
                  }),
                }),
                new Promise((resolve) => setTimeout(resolve, 1800)),
              ])

              const verifyData = await verifyRes.json()
              if (!verifyRes.ok || !verifyData.success) {
                throw new Error(verifyData.error || "Payment verification failed. Please contact support.")
              }

              if (verifyData.invoiceToken) {
                sessionStorage.setItem("invoice_token", verifyData.invoiceToken)
              }
              if (isDirectMode) {
                try {
                  sessionStorage.removeItem("claspo_direct_checkout")
                } catch {}
                window.location.href = `/order-confirmed?payment_id=${response.razorpay_payment_id}&mode=direct`
              } else {
                clearCart()
                window.location.href = `/order-confirmed?payment_id=${response.razorpay_payment_id}`
              }
            } catch (vErr: any) {
              setConfirmingOrder(false)
              setError(vErr.message || "Payment verification failed.")
              setLoading(false)
              isSubmitting.current = false
            }
          },
          modal: {
            ondismiss: function () {
              setLoading(false)
              isSubmitting.current = false
              setPaymentNotice({
                type: "cancelled",
                title: "Payment Cancelled",
                message:
                  "You closed the payment window before completing payment. No amount was deducted, and your cart & delivery details are saved so you can retry whenever you're ready.",
              })
              fetch("/api/activity", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  activityType: "PAYMENT_CANCELLED",
                  description: `Customer cancelled Razorpay checkout for order ${data.orderId}`,
                }),
              }).catch(() => {})
            },
          },
        }

        const rzp = new window.Razorpay(options)
        rzp.on("payment.failed", function (failResp: any) {
          const reason = failResp?.error?.description || "Payment failed. Please try another payment method."
          setError(reason)
          setPaymentNotice({
            type: "failed",
            title: "Payment Not Completed",
            message: `${reason} No order was placed and no stock or wallet balance was deducted. Please retry with UPI, card, or another method.`,
          })
          fetch("/api/activity", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              activityType: "PAYMENT_FAILED",
              description: `Razorpay payment failed (${data.orderId}): ${reason}`,
            }),
          }).catch(() => {})
          setLoading(false)
          isSubmitting.current = false
        })
        rzp.open()
      } catch (err: any) {
        setError(err.message || "Something went wrong. Please try again.")
        setLoading(false)
        isSubmitting.current = false
      }
    },
    [items, form, clearCart, saveInfo, syncing, hasUnavailableItems, priceChangeConfirmed, payableTotal, useWallet, cleanWalletApplied, syncActiveCheckout, shippingCharge, shippingLoading, shippingError, isDirectMode, savedInfoStorageKey]
  )

  if (confirmingOrder) {
    return (
      <div
        className="checkout-page"
        style={{
          minHeight: "82vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "40px 20px",
          background: "#FAFAFA",
        }}
      >
        <div
          style={{
            maxWidth: 520,
            width: "100%",
            background: "#FFFFFF",
            borderRadius: 20,
            border: "1px solid #E5E7EB",
            boxShadow: "0 14px 40px rgba(0, 0, 0, 0.06)",
            padding: "40px 32px",
            textAlign: "center",
          }}
        >
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
            <ClaspoLoader size={190} />
          </div>

          <div
            style={{
              display: "inline-block",
              background: "#FFF5EE",
              color: "#F36B12",
              border: "1px solid #FED7AA",
              fontSize: 11.5,
              fontWeight: 800,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              padding: "5px 14px",
              borderRadius: 9999,
              marginBottom: 14,
            }}
          >
            Payment Received • Finalizing Order
          </div>

          <h1
            style={{
              fontSize: 24,
              fontWeight: 900,
              color: "#17191C",
              margin: "0 0 12px",
              letterSpacing: "-0.02em",
            }}
          >
            Please Do Not Leave This Page
          </h1>

          <p
            style={{
              fontSize: 14.5,
              color: "#4B5563",
              lineHeight: 1.65,
              margin: "0 0 22px",
            }}
          >
            Thank you for shopping with <strong>CLASPO</strong>! We are securely verifying your payment,
            confirming your order, and preparing your GST tax invoice. Please do not close, refresh, or
            navigate away from this window.
          </p>

          <div
            style={{
              background: "#FFF9F5",
              border: "1px solid #FED7AA",
              borderRadius: 10,
              padding: "12px 16px",
              fontSize: 13,
              fontWeight: 600,
              color: "#C2410C",
            }}
          >
            Redirecting you to your order confirmation &amp; invoice shortly…
          </div>
        </div>
      </div>
    )
  }

  if (status === "loading" || !modeReady) {
    return <ClaspoLoader fullScreen message="Loading checkout…" />
  }

  if (status === "unauthenticated") {
    return null
  }

  if (items.length === 0) {
    return (
      <div className="checkout-page">
        <div className="W" style={{ textAlign: "center" }}>
          <p style={{ color: "var(--text2)", marginBottom: 16 }}>
            {isDirectMode ? "No product selected for direct checkout." : "Your cart is empty."}
          </p>
          <Link href="/products" className="btn bp">
            Browse Products
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="checkout-page">
      <div className="W">
        <div style={{ marginBottom: 20 }}>
          <BackButton fallbackRoute={isDirectMode && items[0]?.id ? `/products/${items[0].id}` : "/cart"} />
        </div>

        <div style={{ marginBottom: 48 }}>
          <div className="lbl" style={{ marginBottom: 16 }}>SECURE CHECKOUT</div>
          <h1 className="D3">Complete Your Order</h1>
        </div>

        {paymentNotice && (
          <div
            role="status"
            style={{
              marginBottom: 24,
              padding: "16px 20px",
              borderRadius: 12,
              background: paymentNotice.type === "cancelled" ? "#FFF7ED" : "#FEF2F2",
              border: `1.5px solid ${paymentNotice.type === "cancelled" ? "#FDBA74" : "#FCA5A5"}`,
              color: paymentNotice.type === "cancelled" ? "#9A3412" : "#991B1B",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: 14.5, marginBottom: 4 }}>
                {paymentNotice.title}
              </div>
              <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>
                {paymentNotice.message}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPaymentNotice(null)}
              aria-label="Dismiss notice"
              style={{
                background: "transparent",
                border: "none",
                color: "inherit",
                fontSize: 18,
                fontWeight: 700,
                cursor: "pointer",
                lineHeight: 1,
                padding: "2px 6px",
              }}
            >
              ×
            </button>
          </div>
        )}

        {priceChanges.length > 0 && !priceChangeConfirmed && (
          <div
            role="alert"
            style={{
              marginBottom: 24,
              padding: "16px 20px",
              borderRadius: 12,
              background: "#FFF4ED",
              border: "1.5px solid #F36B12",
              color: "#17191C",
            }}
          >
            <div style={{ fontWeight: 800, fontSize: 15, color: "#D9570A", marginBottom: 6 }}>
              Prices Updated Since Adding to Cart
            </div>
            <ul style={{ margin: "0 0 12px 18px", padding: 0, fontSize: 14, lineHeight: 1.6 }}>
              {priceChanges.map((c) => (
                <li key={c.id}>
                  <strong>{c.name}</strong>: updated from {formatPrice(c.previousPrice)} to{" "}
                  <strong style={{ color: "#F36B12" }}>{formatPrice(c.newPrice)}</strong>.
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={confirmPriceChanges}
              style={{
                padding: "9px 18px",
                borderRadius: 8,
                border: "none",
                background: "#F36B12",
                color: "#FFFFFF",
                fontSize: 13.5,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Confirm Updated Total ({formatPrice(subtotal + (shippingCharge ?? 0))})
            </button>
          </div>
        )}

        {hasUnavailableItems && (
          <div
            role="alert"
            style={{
              marginBottom: 24,
              padding: "14px 18px",
              borderRadius: 10,
              background: "#FEF2F2",
              border: "1px solid #FCA5A5",
              color: "#DC2626",
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            {isDirectMode
              ? "This product or selected pack is currently unavailable or out of stock. Please return to the product page."
              : "Some items in your cart are unavailable or out of stock. Please return to your cart to remove them before paying."}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="checkout-layout" style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: 64, alignItems: "start" }}>

            {/* ── Details form ─────────────────────────────────────────── */}
            <div>
              <h2 style={{ fontFamily: "var(--font-sora)", fontSize: 20, fontWeight: 700, marginBottom: 28 }}>
                Your Details
              </h2>

              <div className="fields-2col" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, marginBottom: 18 }}>
                <Field label="First Name" placeholder="John" value={form.firstName} onChange={set("firstName")} required maxLength={50} />
                <Field label="Last Name" placeholder="Smith" value={form.lastName} onChange={set("lastName")} required maxLength={50} />
              </div>

              <div className="fields-2col" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, marginBottom: 18 }}>
                <Field label="Email Address" type="email" placeholder="you@example.com" value={form.email} onChange={set("email")} required maxLength={254} />
                <Field
                  label="Phone Number"
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  title="Please enter a 10-digit phone number"
                  placeholder="1234567890"
                  value={form.phone}
                  onChange={set("phone")}
                  onBlur={() => setPhoneTouched(true)}
                  error={phoneError}
                  required
                  maxLength={10}
                />
              </div>

              <div className="fields-3col" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 18, marginBottom: 18 }}>
                <div>
                  <Field
                    label="Postal Code"
                    placeholder="380008"
                    value={form.postalCode}
                    onChange={set("postalCode")}
                    inputMode="numeric"
                    maxLength={6}
                    required
                  />
                  {shippingLoading && /^[1-9][0-9]{5}$/.test(form.postalCode.trim()) && (
                    <div style={{ fontSize: 11.5, color: "#6B7280", marginTop: 4 }}>
                      Detecting city &amp; state…
                    </div>
                  )}
                </div>
                <Field label="City" placeholder="Ahmedabad" value={form.city} onChange={set("city")} required maxLength={100} />
                <Field label="State / Province" placeholder="Gujarat" value={form.province} onChange={set("province")} required maxLength={100} />
              </div>

              <div style={{ marginBottom: 18 }}>
                <Field label="Address" placeholder="House No., Building, Street, Area" value={form.address1} onChange={set("address1")} required maxLength={200} />
              </div>

              <div style={{ marginBottom: 24 }}>
                <Field
                  label="GST Number (Optional)"
                  placeholder="Enter GST Number"
                  value={form.gstNumber}
                  onChange={(e) => setForm((prev) => ({ ...prev, gstNumber: e.target.value.toUpperCase() }))}
                  onBlur={() => setGstTouched(true)}
                  error={gstError}
                  maxLength={15}
                />
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", marginBottom: 32 }}>
                <input type="checkbox" checked={saveInfo} onChange={(e) => setSaveInfo(e.target.checked)} style={{ accentColor: "var(--acc)", width: 16, height: 16 }} />
                <span style={{ fontSize: 14, color: "var(--text2)", fontWeight: 500 }}>Save this information for next time</span>
              </label>

              {error && (
                <div style={{ marginTop: 20, padding: "14px 18px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 12, color: "#ef4444", fontSize: 14 }}>
                  {error}
                </div>
              )}
            </div>

            {/* ── Order summary ─────────────────────────────────────────── */}
            <div className="checkout-summary" style={{ background: "var(--cBg)", border: "1px solid var(--bd)", borderRadius: "var(--rL)", padding: 32, position: "sticky", top: 100 }}>
              <div style={{ fontFamily: "var(--font-sora)", fontSize: 14, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 16, color: "var(--text2)" }}>
                Order Summary
              </div>

              <FreeShippingBanner variant="checkout" />

              {items.map((item) => (
                <div key={`${item.productId || item.id}::${item.selectedColor?.name || ""}::${item.selectedPack?.id || ""}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12, fontSize: 14 }}>
                  <span style={{ color: "var(--text2)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span>{item.name}</span>
                    {item.selectedPack && (
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: "#D9570A", background: "#FFF5EE", border: "1px solid #FED7AA", padding: "1px 7px", borderRadius: 999 }}>
                        {item.selectedPack.label}
                      </span>
                    )}
                    {item.selectedColor && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "#374151", background: "#F3F4F6", padding: "1px 7px", borderRadius: 999 }}>
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            backgroundColor: item.selectedColor.hex,
                            border: "1px solid #D1D5DB",
                            display: "inline-block",
                          }}
                        />
                        {item.selectedColor.name}
                      </span>
                    )}
                    <span>× {item.quantity}</span>
                  </span>
                  <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                    {formatPrice(item.price * item.quantity)}
                  </span>
                </div>
              ))}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12, fontSize: 13, color: "var(--text2)", marginTop: 12 }}>
                <span style={{ flexShrink: 0 }}>
                  Shipping {shippingCharge !== null ? "" : ""}
                </span>
                <span style={{ textAlign: "right" }}>
                  {shippingLoading ? (
                    <span style={{ fontStyle: "italic" }}>Calculating shipping…</span>
                  ) : shippingCharge !== null ? (
                    <div>
                      {shippingCharge === 0 ? (
                        <span style={{ fontWeight: 700, color: "#16a34a" }}>Free Shipping</span>
                      ) : (
                        <span style={{ fontWeight: 700, color: "var(--text)" }}>{formatPrice(shippingCharge)}</span>
                      )}
                      {shippingDetails?.chargeableWeightGrams && (
                        <div style={{ fontSize: 10.5, color: "var(--text2)", marginTop: 2 }}>
                          Chargeable: {(shippingDetails.chargeableWeightGrams / 1000).toFixed(2)} kg
                        </div>
                      )}
                    </div>
                  ) : shippingError ? (
                    <span style={{ color: "#DC2626", fontWeight: 600, fontSize: 12 }}>
                      {shippingError}
                    </span>
                  ) : (
                    <span style={{ fontStyle: "italic", fontSize: 12 }}>
                      Enter delivery PIN code to calculate shipping.
                    </span>
                  )}
                </span>
              </div>

              {/* Coupon Code */}
              <div style={{ marginTop: 12, padding: "12px 14px", borderRadius: 10, background: "#F9FAFB", border: "1px solid #E5E7EB" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#17191C", marginBottom: 8 }}>
                  Have a Coupon Code?
                </div>
                {appliedCoupon ? (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, background: "#ECFDF5", border: "1px solid #A7F3D0", padding: "8px 10px", borderRadius: 8 }}>
                    <div>
                      <span style={{ fontFamily: "monospace", fontWeight: 800, fontSize: 13.5, color: "#065F46", letterSpacing: "0.06em" }}>
                        {appliedCoupon.couponCode}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: "#059669", marginLeft: 8 }}>
                        ({appliedCoupon.discountPercentage}% OFF)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      style={{ background: "transparent", border: "none", color: "#DC2626", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="text"
                      placeholder="Enter 9-char code"
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value.toUpperCase())
                        if (couponError) setCouponError("")
                      }}
                      maxLength={16}
                      style={{
                        flex: 1,
                        padding: "8px 10px",
                        borderRadius: 6,
                        border: "1px solid #D1D5DB",
                        fontSize: 13,
                        fontFamily: "monospace",
                        textTransform: "uppercase",
                        background: "#FFFFFF",
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      disabled={couponLoading}
                      style={{
                        background: "#F36B12",
                        color: "#FFFFFF",
                        border: "none",
                        borderRadius: 6,
                        padding: "8px 14px",
                        fontSize: 12.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {couponLoading ? "Applying..." : "Apply"}
                    </button>
                  </div>
                )}
                {couponError && (
                  <div style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: "#DC2626" }}>
                    {couponError}
                  </div>
                )}
              </div>

              {appliedCoupon && couponDiscountAmount > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 13.5, color: "#059669", fontWeight: 700 }}>
                  <span>Coupon ({appliedCoupon.couponCode} • {appliedCoupon.discountPercentage}% OFF)</span>
                  <span>-{formatPrice(couponDiscountAmount)}</span>
                </div>
              )}

              {/* CLASPO Wallet Integration */}
              <div style={{ marginTop: 12, padding: "12px 14px", borderRadius: 10, background: "#FFF8F3", border: "1px solid #FED7AA" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#17191C" }}>CLASPO Wallet</span>
                  <span style={{ fontSize: 13, fontWeight: 800, color: "#D9570A" }}>
                    {walletLoading ? "Loading…" : formatPrice(walletBalance)}
                  </span>
                </div>
                {walletBalance > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: "#374151" }}>
                      <input
                        type="checkbox"
                        checked={useWallet}
                        onChange={(e) => {
                          setUseWallet(e.target.checked)
                          if (e.target.checked && walletInputAmount === "") {
                            setWalletInputAmount(String(maxApplicableWallet))
                          }
                        }}
                        style={{ accentColor: "#F36B12", width: 15, height: 15 }}
                      />
                      <span>Apply wallet balance to this order</span>
                    </label>
                    {useWallet && (
                      <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8 }}>
                        <label htmlFor="wallet-apply-amount" style={{ fontSize: 12, color: "#4B5563", whiteSpace: "nowrap" }}>
                          Amount (₹):
                        </label>
                        <input
                          id="wallet-apply-amount"
                          type="number"
                          min={0}
                          max={maxApplicableWallet}
                          step="0.01"
                          value={walletInputAmount}
                          onChange={(e) => setWalletInputAmount(e.target.value)}
                          style={{
                            width: "100%",
                            padding: "6px 10px",
                            borderRadius: 6,
                            border: "1px solid #D1D5DB",
                            fontSize: 13,
                            background: "#FFFFFF",
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {cleanWalletApplied > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 13.5, color: "#059669", fontWeight: 700 }}>
                  <span>Wallet Applied</span>
                  <span>-{formatPrice(cleanWalletApplied)}</span>
                </div>
              )}

              <div style={{ borderTop: "1px solid var(--bd)", marginTop: 16, paddingTop: 16, display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <div>
                  <span style={{ fontFamily: "var(--font-sora)", fontWeight: 700 }}>Total</span>
                  {shippingCharge === null && (
                    <div style={{ fontSize: 10.5, color: "var(--text2)", marginTop: 2 }}>
                      *Shipping not calculated yet
                    </div>
                  )}
                </div>
                <span style={{ fontFamily: "var(--font-sora)", fontWeight: 800, fontSize: 20, color: "var(--acc)" }}>
                  {formatPrice(payableTotal)}
                </span>
              </div>

              <button
                type="submit"
                className="btn bp"
                disabled={
                  loading ||
                  syncing ||
                  hasUnavailableItems ||
                  !priceChangeConfirmed ||
                  shippingLoading ||
                  shippingCharge === null ||
                  Boolean(shippingError)
                }
                style={{
                  width: "100%",
                  justifyContent: "center",
                  marginTop: 24,
                  opacity:
                    loading ||
                    syncing ||
                    hasUnavailableItems ||
                    !priceChangeConfirmed ||
                    shippingLoading ||
                    shippingCharge === null ||
                    Boolean(shippingError)
                      ? 0.55
                      : 1,
                }}
              >
                {syncing
                  ? "Syncing Prices…"
                  : loading
                  ? "Processing Payment…"
                  : !priceChangeConfirmed
                  ? "Confirm Updated Total Above"
                  : shippingLoading
                  ? "Calculating Shipping…"
                  : shippingError
                  ? "Shipping Unavailable"
                  : shippingCharge === null
                  ? "Enter 6-Digit Delivery PIN"
                  : payableTotal === 0
                  ? `Place Order (${formatPrice(0)} via Wallet)`
                  : `Pay Now (${formatPrice(payableTotal)})`}
              </button>

              <p style={{ textAlign: "center", marginTop: 12, fontSize: 12, color: "var(--textM)" }}>
                Secured by Razorpay
              </p>
            </div>
          </div>
        </form>
        <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />
      </div>
    </div>
  )
}

// ── Reusable field ─────────────────────────────────────────────────────────────
function Field({
  label,
  placeholder,
  value,
  onChange,
  onBlur,
  type = "text",
  inputMode,
  pattern,
  title,
  error,
  required = false,
  maxLength,
}: {
  label: string
  placeholder?: string
  value: string
  onChange: (e: ChangeEvent<HTMLInputElement>) => void
  onBlur?: () => void
  type?: string
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]
  pattern?: string
  title?: string
  error?: string
  required?: boolean
  maxLength?: number
}) {
  return (
    <div className="form-field">
      <label className="form-label">{label}</label>
      <input
        type={type}
        inputMode={inputMode}
        pattern={pattern}
        title={title}
        className="form-input"
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        required={required}
        maxLength={maxLength}
        autoComplete="on"
        aria-invalid={Boolean(error)}
      />
      {error && (
        <span style={{ display: "block", marginTop: 6, fontSize: 12, fontWeight: 600, color: "#DC2626" }}>
          {error}
        </span>
      )}
    </div>
  )
}

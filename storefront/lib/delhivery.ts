/**
 * @file lib/delhivery.ts
 * @description Dedicated server-side shipping service for Delhivery API integration.
 *
 * Implements:
 *   1. PIN code serviceability check via Delhivery Pin Codes API:
 *      GET /c/api/pin-codes/json/?filter_codes={pincode}
 *   2. Package dimensions & chargeable weight calculation:
 *      - Actual weight in grams
 *      - Stacking package dimensions (Length = max(L), Width = max(W), Height = sum(H * qty))
 *      - Volumetric weight = (L * W * H) / 5000 kg = (L * W * H) / 5 g
 *      - Chargeable weight = max(actual weight, volumetric weight)
 *   3. Shipping rate calculation via Delhivery Last-Mile Rate API:
 *      GET /api/kinko/v1/invoice/charges/.json?md=S&cgm={grams}&o_pin={originPin}&d_pin={destPin}&ss=Delivered
 *
 * Security:
 *   - Server-side only; DELHIVERY_API_TOKEN is NEVER exposed to the client.
 */

import type { Product } from "@/lib/sheets"

export interface PackageCalculationResult {
  actualWeightGrams: number
  volumetricWeightGrams: number
  chargeableWeightGrams: number
  dimensions: {
    length: number
    width: number
    height: number
  }
}

export interface PackageCalculationError {
  error: string
  missingProduct?: string
}

export interface PincodeServiceabilityResult {
  serviceable: boolean
  pincode: string
  district?: string
  state?: string
  prePaid?: boolean
  cod?: boolean
  error?: string
}

export interface ShippingRateCalculationResult {
  success: boolean
  shippingCharge?: number
  currency?: string
  serviceable?: boolean
  chargeableWeightGrams?: number
  actualWeightGrams?: number
  volumetricWeightGrams?: number
  dimensions?: {
    length: number
    width: number
    height: number
  }
  shippingProvider: "Delhivery"
  originPincode?: string
  destinationPincode?: string
  city?: string
  state?: string
  error?: string
  unconfigured?: boolean
}

const INDIAN_STATE_CODE_MAP: Record<string, string> = {
  AN: "Andaman and Nicobar Islands",
  AP: "Andhra Pradesh",
  AR: "Arunachal Pradesh",
  AS: "Assam",
  BR: "Bihar",
  CH: "Chandigarh",
  CG: "Chhattisgarh",
  CT: "Chhattisgarh",
  DD: "Dadra and Nagar Haveli and Daman and Diu",
  DN: "Dadra and Nagar Haveli and Daman and Diu",
  DL: "Delhi",
  GA: "Goa",
  GJ: "Gujarat",
  HR: "Haryana",
  HP: "Himachal Pradesh",
  JK: "Jammu and Kashmir",
  JH: "Jharkhand",
  KA: "Karnataka",
  KL: "Kerala",
  LA: "Ladakh",
  LD: "Lakshadweep",
  MP: "Madhya Pradesh",
  MH: "Maharashtra",
  MN: "Manipur",
  ML: "Meghalaya",
  MZ: "Mizoram",
  NL: "Nagaland",
  OD: "Odisha",
  OR: "Odisha",
  PY: "Puducherry",
  PB: "Punjab",
  RJ: "Rajasthan",
  SK: "Sikkim",
  TN: "Tamil Nadu",
  TG: "Telangana",
  TS: "Telangana",
  TR: "Tripura",
  UP: "Uttar Pradesh",
  UK: "Uttarakhand",
  UT: "Uttarakhand",
  WB: "West Bengal",
}

export function resolveIndianStateName(raw?: string): string {
  const cleaned = String(raw || "").trim()
  if (!cleaned) return ""
  const upper = cleaned.toUpperCase()
  return INDIAN_STATE_CODE_MAP[upper] || cleaned
}

/**
 * Validates whether an Indian PIN code is structurally valid (6 digits, first digit 1-9).
 */
export function isValidPincode(pincode: string | number): boolean {
  const clean = String(pincode || "").trim()
  return /^[1-9][0-9]{5}$/.test(clean)
}

/**
 * Server-only helper to read and validate Delhivery environment configuration.
 */
export function getDelhiveryConfig() {
  const token = (process.env.DELHIVERY_API_TOKEN || "").trim()
  const pickupPincode = (process.env.DELHIVERY_PICKUP_PINCODE || "").trim()
  const pickupLocation = (process.env.DELHIVERY_PICKUP_LOCATION || "").trim()
  const rawBaseUrl = (process.env.DELHIVERY_API_BASE_URL || "https://track.delhivery.com").trim()
  const baseUrl = rawBaseUrl.replace(/\/+$/, "")

  const isConfigured = Boolean(token && pickupPincode)

  return {
    token,
    pickupPincode,
    pickupLocation,
    baseUrl,
    isConfigured,
  }
}

/**
 * Calculates total shipment weight and bounding package dimensions for a list of cart products.
 *
 * If any product in the shipment is missing length, width, height, or actualWeight,
 * rate calculation is stopped and the product name is clearly reported.
 */
export function calculatePackageDimensionsAndWeight(
  items: Array<{ product: Product; quantity: number }>
): PackageCalculationResult | PackageCalculationError {
  if (!items || items.length === 0) {
    return { error: "Cart is empty." }
  }

  let totalActualWeightGrams = 0
  let maxSortedL = 0
  let maxSortedW = 0
  let totalStackedH = 0

  for (const item of items) {
    const p = item.product
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1))

    const length = Number(p.length)
    const width = Number(p.width)
    const height = Number(p.height)
    const weight = Number(p.actualWeight)

    if (
      !Number.isFinite(length) || length <= 0 ||
      !Number.isFinite(width) || width <= 0 ||
      !Number.isFinite(height) || height <= 0 ||
      !Number.isFinite(weight) || weight <= 0
    ) {
      return {
        error: `Product "${p.name || p.productName || p.id}" is missing dimensions or weight for shipping calculation.`,
        missingProduct: p.name || p.productName || p.id,
      }
    }

    // Convert weight to grams
    const unit = (p.weightUnit || "").trim().toLowerCase()
    const weightInGrams = unit === "kg" ? weight * 1000 : weight
    totalActualWeightGrams += weightInGrams * qty

    // Sort single item dimensions so dim[0] >= dim[1] >= dim[2]
    const dims = [length, width, height].sort((a, b) => b - a)
    const itemL = dims[0]
    const itemW = dims[1]
    const itemH = dims[2]

    if (itemL > maxSortedL) maxSortedL = itemL
    if (itemW > maxSortedW) maxSortedW = itemW
    totalStackedH += itemH * qty
  }

  const finalL = Math.max(1, Math.round(maxSortedL * 10) / 10)
  const finalW = Math.max(1, Math.round(maxSortedW * 10) / 10)
  const finalH = Math.max(1, Math.round(totalStackedH * 10) / 10)

  // Delhivery volumetric weight formula:
  // Volumetric weight (kg) = (L * W * H) / 5000 (with dimensions in cm)
  // Volumetric weight (g) = (L * W * H) / 5
  const volumetricWeightGrams = Math.round((finalL * finalW * finalH) / 5)
  const actualWeightGrams = Math.round(totalActualWeightGrams)
  const chargeableWeightGrams = Math.max(actualWeightGrams, volumetricWeightGrams)

  return {
    actualWeightGrams,
    volumetricWeightGrams,
    chargeableWeightGrams,
    dimensions: {
      length: finalL,
      width: finalW,
      height: finalH,
    },
  }
}

/**
 * Validates PIN code serviceability with Delhivery.
 * Endpoint: GET /c/api/pin-codes/json/?filter_codes={pincode}
 */
export async function checkDelhiveryServiceability(
  pincode: string
): Promise<PincodeServiceabilityResult> {
  const cleanPin = String(pincode || "").trim()
  if (!isValidPincode(cleanPin)) {
    return {
      serviceable: false,
      pincode: cleanPin,
      error: "Please enter a valid 6-digit Indian delivery PIN code.",
    }
  }

  const config = getDelhiveryConfig()
  if (!config.isConfigured) {
    return {
      serviceable: false,
      pincode: cleanPin,
      error: "Shipping is currently unconfigured on the server.",
    }
  }

  try {
    const url = `${config.baseUrl}/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(cleanPin)}`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Token ${config.token}`,
        Accept: "application/json",
      },
      // Cache for 10 minutes to prevent excessive repeat calls for identical pincodes
      next: { revalidate: 600 },
    })

    if (!res.ok) {
      console.error(`Delhivery serviceability API error: ${res.status} ${res.statusText}`)
      return {
        serviceable: false,
        pincode: cleanPin,
        error: "Unable to calculate shipping charges. Please try again.",
      }
    }

    const data = await res.json()
    const codes = data?.delivery_codes
    if (!Array.isArray(codes) || codes.length === 0) {
      return {
        serviceable: false,
        pincode: cleanPin,
        error: "Delivery is not available at this PIN code.",
      }
    }

    const postalCode = codes[0]?.postal_code
    if (!postalCode) {
      return {
        serviceable: false,
        pincode: cleanPin,
        error: "Delivery is not available at this PIN code.",
      }
    }

    // Check prepaid delivery support
    const prePaid = String(postalCode.pre_paid || "").toUpperCase() === "Y"
    const cod = String(postalCode.cod || "").toUpperCase() === "Y"

    if (!prePaid) {
      return {
        serviceable: false,
        pincode: cleanPin,
        prePaid,
        cod,
        error: "Delivery is not available at this PIN code.",
      }
    }

    return {
      serviceable: true,
      pincode: cleanPin,
      district: postalCode.district,
      state: postalCode.state_code,
      prePaid,
      cod,
    }
  } catch (err: any) {
    console.error("Delhivery serviceability network error:", err)
    return {
      serviceable: false,
      pincode: cleanPin,
      error: "Unable to calculate shipping charges. Please try again.",
    }
  }
}

/**
 * Calculates live shipping charges via Delhivery Last-Mile Rate API.
 * Endpoint: GET /api/kinko/v1/invoice/charges/.json?md=S&cgm={grams}&o_pin={originPin}&d_pin={destPin}&ss=Delivered
 */
export async function calculateDelhiveryShippingRate(params: {
  destinationPincode: string
  items: Array<{ product: Product; quantity: number }>
}): Promise<ShippingRateCalculationResult> {
  const cleanPin = String(params.destinationPincode || "").trim()

  if (!isValidPincode(cleanPin)) {
    return {
      success: false,
      shippingProvider: "Delhivery",
      error: "Please enter a valid 6-digit delivery PIN code.",
    }
  }

  // 1. Calculate weight & packaging
  const packageResult = calculatePackageDimensionsAndWeight(params.items)
  if ("error" in packageResult) {
    return {
      success: false,
      shippingProvider: "Delhivery",
      error: packageResult.error,
    }
  }

  const config = getDelhiveryConfig()
  if (!config.isConfigured) {
    return {
      success: false,
      unconfigured: true,
      shippingProvider: "Delhivery",
      chargeableWeightGrams: packageResult.chargeableWeightGrams,
      actualWeightGrams: packageResult.actualWeightGrams,
      volumetricWeightGrams: packageResult.volumetricWeightGrams,
      dimensions: packageResult.dimensions,
      error: "Unable to calculate shipping charges. Delhivery API credentials not configured.",
    }
  }

  // 2. Validate PIN code serviceability
  const serviceability = await checkDelhiveryServiceability(cleanPin)
  if (!serviceability.serviceable) {
    return {
      success: false,
      serviceable: false,
      shippingProvider: "Delhivery",
      chargeableWeightGrams: packageResult.chargeableWeightGrams,
      actualWeightGrams: packageResult.actualWeightGrams,
      volumetricWeightGrams: packageResult.volumetricWeightGrams,
      dimensions: packageResult.dimensions,
      destinationPincode: cleanPin,
      originPincode: config.pickupPincode,
      error: serviceability.error || "Delivery is not available at this PIN code.",
    }
  }

  // 3. Query Delhivery Last-Mile Rate API
  try {
    const queryParams = new URLSearchParams({
      md: "S", // Surface mode
      cgm: String(packageResult.chargeableWeightGrams),
      o_pin: config.pickupPincode,
      d_pin: cleanPin,
      ss: "Delivered",
    })

    const url = `${config.baseUrl}/api/kinko/v1/invoice/charges/.json?${queryParams.toString()}`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Token ${config.token}`,
        Accept: "application/json",
      },
    })

    if (!res.ok) {
      console.error(`Delhivery rate API error: ${res.status} ${res.statusText}`)
      return {
        success: false,
        shippingProvider: "Delhivery",
        error: "Unable to calculate shipping charges. Please try again.",
      }
    }

    const data = await res.json()
    // Delhivery charges endpoint returns an array of rate quotes
    const quote = Array.isArray(data) ? data[0] : data
    const rawTotal = quote?.total_amount != null ? Number(quote.total_amount) : null

    if (rawTotal === null || !Number.isFinite(rawTotal) || rawTotal <= 0) {
      console.error("Delhivery returned invalid rate response:", data)
      return {
        success: false,
        shippingProvider: "Delhivery",
        error: "Unable to calculate shipping charges. Please try again.",
      }
    }

    const shippingCharge = Math.round(rawTotal * 100) / 100

    return {
      success: true,
      serviceable: true,
      shippingCharge,
      currency: "INR",
      shippingProvider: "Delhivery",
      chargeableWeightGrams: packageResult.chargeableWeightGrams,
      actualWeightGrams: packageResult.actualWeightGrams,
      volumetricWeightGrams: packageResult.volumetricWeightGrams,
      dimensions: packageResult.dimensions,
      originPincode: config.pickupPincode,
      destinationPincode: cleanPin,
      city: serviceability.district || "",
      state: resolveIndianStateName(serviceability.state),
    }
  } catch (err: any) {
    console.error("Delhivery rate calculation network error:", err)
    return {
      success: false,
      shippingProvider: "Delhivery",
      error: "Unable to calculate shipping charges. Please try again.",
    }
  }
}

// ── Delhivery One Shipment Booking & Tracking ────────────────────────────────

export interface DelhiveryBookingInput {
  orderId: string
  customerName: string
  phoneNumber: string
  shippingAddress: string
  deliveryPincode: string
  productsDesc: string
  quantity: number
  actualWeightGrams: number
  lengthCm: number
  widthCm: number
  heightCm: number
  paymentMethod: string
  orderValue: number
  collectableCodAmount: number
}

export interface DelhiveryBookingResult {
  success: boolean
  awbNumber?: string
  shipmentId?: string
  courierName?: string
  trackingUrl?: string
  bookingDate?: string
  error?: string
}

export interface DelhiveryTrackingClassification {
  shipmentStatus: string
  eventType: string
  eventLocation: string
  instructions: string
  eventTimestamp: string
  isPickedUp: boolean
  isDelivered: boolean
  isException: boolean
  isCancelled: boolean
  isRto: boolean
}

export function classifyDelhiveryEvent(params: {
  status?: string
  statusType?: string
  statusLocation?: string
  instructions?: string
  statusDateTime?: string
}): DelhiveryTrackingClassification {
  const status = String(params.status || "").trim() || "In Transit"
  const statusType = String(params.statusType || "").trim().toUpperCase()
  const instructions = String(params.instructions || "").trim()
  const eventLocation = String(params.statusLocation || "").trim()
  const eventTimestamp = String(params.statusDateTime || "").trim() || new Date().toISOString()

  const combined = `${status} ${instructions}`.toLowerCase()

  const isRto =
    statusType === "RT" ||
    /\b(rto|returned to origin)\b/i.test(combined)

  const isCancelled =
    !isRto &&
    (statusType === "CN" || /\b(cancel|cancelled)\b/i.test(combined))

  // Exceptions / RTO / Cancellations must never be marked as Delivered
  const isException =
    isRto ||
    isCancelled ||
    /\b(undelivered|failed delivery|lost|damaged)\b/i.test(combined)

  // Confirmed delivery only when Delhivery reports DL / Delivered and not an exception/RTO
  const isDelivered =
    !isException &&
    (statusType === "DL" || /\bdelivered\b/i.test(status))

  // Awaiting pickup / manifested statuses must NOT mark the order as Shipping
  const isAwaitingPickup =
    /\b(manifested|not picked|pickup scheduled|pickup pending|ready for pickup|pending pickup)\b/i.test(
      combined
    )

  // Verified physical pickup / transit / out for delivery
  const isPickedUp =
    !isException &&
    !isAwaitingPickup &&
    (isDelivered ||
      statusType === "UD" ||
      statusType === "OO" ||
      /\b(picked up|in transit|dispatched|out for delivery|reached|bagged|ofd)\b/i.test(combined))

  return {
    shipmentStatus: status,
    eventType: statusType || (isDelivered ? "DL" : isException ? "EX" : isPickedUp ? "IT" : "UD"),
    eventLocation,
    instructions,
    eventTimestamp,
    isPickedUp,
    isDelivered,
    isException,
    isCancelled,
    isRto,
  }
}

export async function bookDelhiveryShipment(
  input: DelhiveryBookingInput
): Promise<DelhiveryBookingResult> {
  const config = getDelhiveryConfig()
  if (!config.isConfigured) {
    return {
      success: false,
      error: "Delhivery API credentials (DELHIVERY_API_TOKEN / DELHIVERY_PICKUP_PINCODE) are not configured on the server.",
    }
  }

  const cleanPin = String(input.deliveryPincode || "").trim()
  if (!isValidPincode(cleanPin)) {
    return {
      success: false,
      error: `Invalid delivery PIN code "${cleanPin}" for order ${input.orderId}.`,
    }
  }

  const cleanPhone = String(input.phoneNumber || "").replace(/\D/g, "").slice(-10)
  if (!/^[0-9]{10}$/.test(cleanPhone)) {
    return {
      success: false,
      error: `Invalid 10-digit customer phone number for order ${input.orderId}.`,
    }
  }

  if (!input.shippingAddress.trim()) {
    return {
      success: false,
      error: `Delivery address is missing for order ${input.orderId}.`,
    }
  }

  const isCod = input.paymentMethod.trim().toLowerCase() === "cod"
  const weightGrams = Math.max(100, Math.round(input.actualWeightGrams || 500))

  const addressParts = input.shippingAddress.split(",").map((s) => s.trim()).filter(Boolean)
  const inferredCity = addressParts.length >= 3 ? addressParts[addressParts.length - 3] : ""
  const inferredState = addressParts.length >= 2 ? addressParts[addressParts.length - 2] : ""

  const shipmentPayload: Record<string, unknown> = {
    name: input.customerName.trim() || "Customer",
    add: input.shippingAddress.trim(),
    pin: cleanPin,
    city: inferredCity,
    state: inferredState,
    country: "India",
    phone: cleanPhone,
    order: input.orderId,
    payment_mode: isCod ? "COD" : "Prepaid",
    cod_amount: isCod ? Math.max(0, Math.round(input.collectableCodAmount * 100) / 100) : 0,
    total_amount: Math.max(1, Math.round(input.orderValue * 100) / 100),
    products_desc: (input.productsDesc || "CLASPO Order").slice(0, 200),
    quantity: Math.max(1, Math.floor(input.quantity || 1)),
    weight: weightGrams,
    shipment_length: Math.max(1, Math.round(input.lengthCm || 10)),
    shipment_width: Math.max(1, Math.round(input.widthCm || 10)),
    shipment_height: Math.max(1, Math.round(input.heightCm || 10)),
  }

  if (!config.pickupLocation) {
    return {
      success: false,
      error:
        "DELHIVERY_PICKUP_LOCATION is not set. Add your exact Delhivery One pickup/warehouse name to .env.local (e.g. DELHIVERY_PICKUP_LOCATION=YourWarehouseName) and restart the server.",
    }
  }

  const pickupLocationPayload = { name: config.pickupLocation }

  const body = new URLSearchParams({
    format: "json",
    data: JSON.stringify({
      shipments: [shipmentPayload],
      pickup_location: pickupLocationPayload,
    }),
  })

  try {
    const res = await fetch(`${config.baseUrl}/api/cmu/create.json`, {
      method: "POST",
      headers: {
        Authorization: `Token ${config.token}`,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15000),
    })

    const rawText = await res.text()
    let data: any = null
    try {
      data = JSON.parse(rawText)
    } catch {
      return {
        success: false,
        error: `Delhivery API returned unexpected response (${res.status}).`,
      }
    }

    const pkg = Array.isArray(data?.packages) ? data.packages[0] : null
    const awb = pkg?.waybill ? String(pkg.waybill).trim() : ""
    const pkgStatus = String(pkg?.status || "").toLowerCase()
    const pkgRemarks = Array.isArray(pkg?.remarks)
      ? pkg.remarks.join("; ")
      : pkg?.remarks
      ? String(pkg.remarks)
      : ""

    if (!res.ok || data?.success === false || !awb || pkgStatus === "fail") {
      const rawErr =
        pkgRemarks ||
        data?.rmk ||
        data?.error ||
        `Delhivery booking failed (${res.status}).`
      console.error("[Delhivery Booking Failed]", {
        orderId: input.orderId,
        httpStatus: res.status,
        pickupLocationName: config.pickupLocation,
        deliveryPincode: cleanPin,
        error: rawErr,
      })
      const warehouseHint = /ClientWarehouse matching query does not exist/i.test(rawErr)
        ? ` Delhivery could not find an active pickup location named "${config.pickupLocation}" under this API token's account. Check Delhivery One → Settings → Pickup Locations and set DELHIVERY_PICKUP_LOCATION to the exact Pickup Location Name (not the street address).`
        : ""
      return {
        success: false,
        error: `${rawErr}${warehouseHint}`,
      }
    }

    const shipmentId = String(data?.upload_wbn || pkg?.refnum || input.orderId)
    return {
      success: true,
      awbNumber: awb,
      shipmentId,
      courierName: "Delhivery",
      trackingUrl: `https://www.delhivery.com/track/package/${encodeURIComponent(awb)}`,
      bookingDate: new Date().toISOString(),
    }
  } catch (err: any) {
    return {
      success: false,
      error: err?.name === "TimeoutError"
        ? "Delhivery booking request timed out. Please retry."
        : err?.message || "Network error while booking Delhivery shipment.",
    }
  }
}

export async function fetchDelhiveryTracking(awbNumber: string): Promise<{
  success: boolean
  classification?: DelhiveryTrackingClassification
  error?: string
}> {
  const config = getDelhiveryConfig()
  if (!config.token) {
    return { success: false, error: "Delhivery API token is not configured." }
  }

  const cleanAwb = String(awbNumber || "").trim()
  if (!cleanAwb) {
    return { success: false, error: "AWB number is required." }
  }

  try {
    const url = `${config.baseUrl}/api/v1/packages/json/?waybill=${encodeURIComponent(cleanAwb)}`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Token ${config.token}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    })

    if (!res.ok) {
      return {
        success: false,
        error: `Delhivery tracking API returned HTTP ${res.status}.`,
      }
    }

    const data = await res.json()
    const shipment = data?.ShipmentData?.[0]?.Shipment
    const statusObj = shipment?.Status
    if (!shipment || !statusObj) {
      return {
        success: false,
        error: "No tracking data found yet for this AWB.",
      }
    }

    const classification = classifyDelhiveryEvent({
      status: statusObj.Status,
      statusType: statusObj.StatusType,
      statusLocation: statusObj.StatusLocation,
      instructions: statusObj.Instructions,
      statusDateTime: statusObj.StatusDateTime,
    })

    return { success: true, classification }
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to fetch Delhivery tracking status.",
    }
  }
}

export interface DelhiveryCancellationResult {
  success: boolean
  cancelled: boolean
  isRto: boolean
  shipmentStatus: string
  apiMessage: string
  error?: string
}

/**
 * Requests shipment cancellation via Delhivery One Shipment Edit/Cancellation API.
 * Endpoint: POST /api/p/edit
 * Body: { waybill, cancellation: "true" }
 */
export async function cancelDelhiveryShipment(params: {
  awbNumber: string
  currentShipmentStatus?: string
}): Promise<DelhiveryCancellationResult> {
  const config = getDelhiveryConfig()
  if (!config.token) {
    return {
      success: false,
      cancelled: false,
      isRto: false,
      shipmentStatus: params.currentShipmentStatus || "Unknown",
      apiMessage: "",
      error: "Delhivery API token is not configured on the server.",
    }
  }

  const cleanAwb = String(params.awbNumber || "").trim()
  if (!cleanAwb) {
    return {
      success: false,
      cancelled: false,
      isRto: false,
      shipmentStatus: params.currentShipmentStatus || "Unknown",
      apiMessage: "",
      error: "AWB number is required to cancel a shipment.",
    }
  }

  try {
    const res = await fetch(`${config.baseUrl}/api/p/edit`, {
      method: "POST",
      headers: {
        Authorization: `Token ${config.token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        waybill: cleanAwb,
        cancellation: "true",
      }),
      signal: AbortSignal.timeout(15000),
    })

    const rawText = await res.text()
    let data: any = null
    try {
      data = JSON.parse(rawText)
    } catch {
      return {
        success: false,
        cancelled: false,
        isRto: false,
        shipmentStatus: params.currentShipmentStatus || "Unknown",
        apiMessage: rawText.slice(0, 300),
        error: `Delhivery cancellation API returned unexpected response (HTTP ${res.status}).`,
      }
    }

    const apiMsg = String(
      data?.remark || data?.message || data?.error || data?.rmk || ""
    ).trim()
    const confirmed = Boolean(res.ok && (data?.status === true || data?.success === true))

    if (!confirmed) {
      const currentLower = (params.currentShipmentStatus || "").toLowerCase()
      const hint = /\b(delivered|out for delivery|ofd)\b/i.test(currentLower)
        ? " Shipment is already out for delivery or delivered; cancellation is not supported."
        : ""
      return {
        success: false,
        cancelled: false,
        isRto: false,
        shipmentStatus: params.currentShipmentStatus || "Unknown",
        apiMessage: apiMsg,
        error: `${apiMsg || `Delhivery rejected cancellation (HTTP ${res.status}).`}${hint}`,
      }
    }

    const pickedOrTransit = /\b(picked up|in transit|dispatched|reached)\b/i.test(
      `${params.currentShipmentStatus || ""} ${apiMsg}`
    )

    return {
      success: true,
      cancelled: true,
      isRto: pickedOrTransit,
      shipmentStatus: pickedOrTransit ? "RTO / Cancelled" : "Cancelled",
      apiMessage: apiMsg || "Shipment cancellation confirmed by Delhivery.",
    }
  } catch (err: any) {
    return {
      success: false,
      cancelled: false,
      isRto: false,
      shipmentStatus: params.currentShipmentStatus || "Unknown",
      apiMessage: "",
      error:
        err?.name === "TimeoutError"
          ? "Delhivery cancellation request timed out. Please retry."
          : err?.message || "Network error while requesting Delhivery cancellation.",
    }
  }
}

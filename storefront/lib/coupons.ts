import type {
  CouponRecipientRecord,
  CouponRecord,
  CouponRedemptionRecord,
} from "@/lib/sheets"

export const COUPON_TIMEZONE = "Asia/Kolkata"
const COUPON_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
export const COUPON_CODE_LENGTH = 9
export type CouponDistributionType = "Public" | "Personal"
export const DEFAULT_MAX_COUPON_RECIPIENTS = 50
export const PROVIDER_MAX_COUPON_RECIPIENTS = 100

export type CouponStatus = "Scheduled" | "Active" | "Expired" | "Disabled"

/**
 * Generates an exact 9-character uppercase alphanumeric coupon code (A-Z, 0-9).
 */
export function generateCouponCode(): string {
  const bytes = new Uint8Array(COUPON_CODE_LENGTH)
  globalThis.crypto.getRandomValues(bytes)
  let code = ""
  for (let i = 0; i < COUPON_CODE_LENGTH; i++) {
    code += COUPON_CHARSET[bytes[i] % COUPON_CHARSET.length]
  }
  return code
}

export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase()
}

export function isValidCouponCodeFormat(code: string): boolean {
  return /^[A-Z0-9]{9}$/.test(normalizeCouponCode(code))
}

/**
 * Converts a date ("YYYY-MM-DD") and time ("HH:mm") in Asia/Kolkata (+05:30) to an ISO UTC string.
 */
export function istDateTimeToIso(dateStr: string, timeStr: string): string | null {
  const d = dateStr.trim()
  const t = timeStr.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}(:\d{2})?$/.test(t)) {
    return null
  }
  const normalizedTime = t.length === 5 ? `${t}:00` : t
  const parsed = new Date(`${d}T${normalizedTime}+05:30`)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }
  return parsed.toISOString()
}

/**
 * Converts an ISO timestamp to { date: "YYYY-MM-DD", time: "HH:mm" } in Asia/Kolkata.
 */
export function isoToIstDateAndTime(isoStr: string): { date: string; time: string } {
  const parsed = new Date(isoStr)
  if (Number.isNaN(parsed.getTime())) {
    return { date: "", time: "" }
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: COUPON_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(parsed)

  const get = (type: string) => parts.find((p) => p.type === type)?.value || ""
  const hour = get("hour") === "24" ? "00" : get("hour")
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${hour}:${get("minute")}`,
  }
}

/**
 * Formats an ISO timestamp for display in Asia/Kolkata (IST).
 */
export function formatIstDisplay(isoStr: string): string {
  const parsed = new Date(isoStr)
  if (Number.isNaN(parsed.getTime())) return "—"
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: COUPON_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(parsed)
  return `${formatted} IST`
}

/**
 * Formats an ISO timestamp as "WED 09 DEC 2026, 14:30" in Asia/Kolkata (IST).
 */
export function formatBannerDateTimeIst(isoStr: string): string {
  const parsed = new Date(isoStr)
  if (Number.isNaN(parsed.getTime())) return ""
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: COUPON_TIMEZONE,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(parsed)

  const get = (type: string) => parts.find((p) => p.type === type)?.value || ""
  const weekday = get("weekday").slice(0, 3).toUpperCase()
  const day = get("day")
  const month = get("month").slice(0, 3).toUpperCase()
  const year = get("year")
  const hour = get("hour") === "24" ? "00" : get("hour")
  const minute = get("minute")

  return `${weekday} ${day} ${month} ${year}, ${hour}:${minute}`
}

/**
 * Formats the coupon banner validity range:
 * "Valid thru WED 09 DEC 2026, 14:30 to FRI 18 DEC 2026, 23:59 IST"
 */
export function formatBannerValidityRange(validFromIso: string, validTillIso: string): string {
  const start = formatBannerDateTimeIst(validFromIso)
  const end = formatBannerDateTimeIst(validTillIso)
  if (!start || !end) return ""
  return `Valid thru ${start} to ${end} IST`
}

export function getCouponStatus(
  coupon: Pick<CouponRecord, "isEnabled" | "validFrom" | "validTill">,
  nowMs = Date.now()
): CouponStatus {
  if (!coupon.isEnabled) return "Disabled"
  const fromMs = new Date(coupon.validFrom).getTime()
  const tillMs = new Date(coupon.validTill).getTime()
  if (Number.isNaN(fromMs) || Number.isNaN(tillMs)) return "Disabled"
  if (nowMs < fromMs) return "Scheduled"
  if (nowMs > tillMs) return "Expired"
  return "Active"
}

/**
 * Selects the active, enabled, published coupon for the homepage hero banner.
 */
export function selectActivePublishedCoupon(
  coupons: CouponRecord[],
  nowMs = Date.now()
): CouponRecord | null {
  const eligible = coupons.filter(
    (c) =>
      c.distributionType !== "Personal" &&
      c.isPublished &&
      c.isEnabled &&
      Boolean(c.bannerImageUrl) &&
      c.discountPercentage > 0 &&
      c.discountPercentage <= 100 &&
      getCouponStatus(c, nowMs) === "Active"
  )
  if (eligible.length === 0) return null
  eligible.sort((a, b) => {
    const aTime = new Date(a.updatedAt || a.createdAt || 0).getTime()
    const bTime = new Date(b.updatedAt || b.createdAt || 0).getTime()
    return bTime - aTime
  })
  return eligible[0]
}

export function calculateCouponDiscount(
  merchandiseSubtotal: number,
  discountPercentage: number
): { discountAmount: number; discountedSubtotal: number } {
  const cleanSubtotal = Math.max(0, Math.round((Number(merchandiseSubtotal) || 0) * 100) / 100)
  const pct = Number(discountPercentage)
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100 || cleanSubtotal <= 0) {
    return { discountAmount: 0, discountedSubtotal: cleanSubtotal }
  }
  const rawDiscount = Math.round(((cleanSubtotal * pct) / 100) * 100) / 100
  const discountAmount = Math.min(cleanSubtotal, rawDiscount)
  const discountedSubtotal = Math.max(0, Math.round((cleanSubtotal - discountAmount) * 100) / 100)
  return { discountAmount, discountedSubtotal }
}

export type CouponValidationResult =
  | { valid: true; coupon: CouponRecord }
  | { valid: false; error: string; code: string }

export function validateCouponForCustomer(params: {
  coupon: CouponRecord | null
  customerEmail: string
  redemptions: CouponRedemptionRecord[]
  recipients?: CouponRecipientRecord[]
  nowMs?: number
}): CouponValidationResult {
  const { coupon, customerEmail, redemptions, recipients = [], nowMs = Date.now() } = params

  if (!coupon) {
    return { valid: false, error: "Invalid coupon code.", code: "INVALID_CODE" }
  }

  if (!coupon.isEnabled) {
    return { valid: false, error: "This coupon is disabled.", code: "COUPON_DISABLED" }
  }

  if (!coupon.isPublished) {
    return { valid: false, error: "Invalid coupon code.", code: "NOT_PUBLISHED" }
  }

  if (!Number.isFinite(coupon.discountPercentage) || coupon.discountPercentage <= 0 || coupon.discountPercentage > 100) {
    return { valid: false, error: "Invalid coupon discount configuration.", code: "INVALID_DISCOUNT" }
  }

  const fromMs = new Date(coupon.validFrom).getTime()
  const tillMs = new Date(coupon.validTill).getTime()

  if (Number.isNaN(fromMs) || Number.isNaN(tillMs)) {
    return { valid: false, error: "Invalid coupon validity period.", code: "INVALID_DATES" }
  }

  if (nowMs < fromMs) {
    return { valid: false, error: "Coupon is not active yet.", code: "NOT_ACTIVE_YET" }
  }

  if (nowMs > tillMs) {
    return { valid: false, error: "Coupon has expired.", code: "COUPON_EXPIRED" }
  }

  const cleanEmail = customerEmail.trim().toLowerCase()

  if (coupon.distributionType === "Personal") {
    const invited = recipients.find(
      (r) =>
        r.couponId === coupon.couponId &&
        r.customerEmail.trim().toLowerCase() === cleanEmail
    )
    if (!invited) {
      return {
        valid: false,
        error: "This personal coupon is not valid for your account.",
        code: "NOT_INVITED",
      }
    }
    if (invited.redemptionStatus === "Redeemed") {
      return { valid: false, error: "You have already used this coupon.", code: "ALREADY_USED" }
    }
  }

  const alreadyUsed = redemptions.some(
    (r) =>
      r.couponId === coupon.couponId &&
      r.customerEmail.trim().toLowerCase() === cleanEmail &&
      r.redemptionStatus === "Used"
  )

  if (alreadyUsed) {
    return { valid: false, error: "You have already used this coupon.", code: "ALREADY_USED" }
  }

  return { valid: true, coupon }
}

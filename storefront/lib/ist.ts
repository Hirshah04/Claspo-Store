/**
 * @file lib/ist.ts
 * @description Indian Standard Time (IST – Asia/Kolkata, UTC+05:30) date utilities
 *   for daily PM business analytics reporting (12:00 AM IST to 11:59:59 PM IST).
 */

const IST_TIMEZONE = "Asia/Kolkata"

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

const istHourFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: IST_TIMEZONE,
  hour: "2-digit",
  hour12: false,
})

const istDisplayDateFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST_TIMEZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
})

const istDisplayTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
})

/**
 * Returns YYYY-MM-DD in IST (Asia/Kolkata).
 */
export function getISTDateKey(date: Date = new Date()): string {
  return istDateFormatter.format(date)
}

/**
 * Parses ISO timestamps or en-IN locale strings ("DD/MM/YYYY, hh:mm:ss am/pm") into a Date.
 */
export function parseFlexibleTimestamp(input: string | Date | undefined | null): Date | null {
  if (!input) return null
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input
  }

  const raw = String(input).trim()
  if (!raw) return null

  const direct = new Date(raw)
  if (!Number.isNaN(direct.getTime())) {
    return direct
  }

  // Handle en-IN format: "10/12/2026, 11:30:00 am" (already IST)
  const enInMatch = raw.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i
  )
  if (enInMatch) {
    const day = Number(enInMatch[1])
    const month = Number(enInMatch[2])
    const year = Number(enInMatch[3])
    let hour = Number(enInMatch[4])
    const minute = Number(enInMatch[5])
    const second = Number(enInMatch[6] || "0")
    const meridiem = enInMatch[7]?.toLowerCase()

    if (meridiem === "pm" && hour < 12) hour += 12
    if (meridiem === "am" && hour === 12) hour = 0

    // Convert IST wall-clock components to UTC Date
    const utcMs = Date.UTC(year, month - 1, day, hour - 5, minute - 30, second)
    const parsed = new Date(utcMs)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }

  return null
}

/**
 * Checks whether a timestamp falls within the target YYYY-MM-DD IST calendar day
 * (12:00:00 AM IST through 11:59:59 PM IST).
 */
export function isTimestampInISTDate(
  timestamp: string | Date | undefined | null,
  targetDateKey: string = getISTDateKey()
): boolean {
  const parsed = parseFlexibleTimestamp(timestamp)
  if (!parsed) return false
  return getISTDateKey(parsed) === targetDateKey
}

/**
 * Returns the 0–23 hour in IST for a given timestamp.
 */
export function getISTHour(timestamp: string | Date | undefined | null): number | null {
  const parsed = parseFlexibleTimestamp(timestamp)
  if (!parsed) return null
  const hourStr = istHourFormatter.format(parsed)
  const hour = parseInt(hourStr, 10)
  if (!Number.isFinite(hour)) return null
  return hour === 24 ? 0 : Math.min(23, Math.max(0, hour))
}

export function formatISTDisplayDate(date: Date = new Date()): string {
  return istDisplayDateFormatter.format(date)
}

export function formatISTTime(date: Date = new Date()): string {
  return `${istDisplayTimeFormatter.format(date)} IST`
}

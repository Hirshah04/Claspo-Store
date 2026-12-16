import crypto from "crypto"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { z } from "zod"
import { getISTDateKey } from "@/lib/ist"
import { PM_COOKIE_NAME, verifyPMSessionToken, isSecureRequest } from "@/lib/pm-auth"
import { recordDailyVisit } from "@/lib/sheets"
import { rateLimit } from "@/lib/rate-limit"

const visitSchema = z.object({
  page: z.string().trim().min(1).max(300),
})

const BOT_UA_REGEX =
  /bot|crawler|spider|slurp|bingpreview|headless|lighthouse|pagespeed|pingdom|uptime|curl|wget|python-requests|go-http-client|postman|insomnia/i

const VISITOR_COOKIE_NAME = "claspo_vid"
const VISITOR_DAY_COOKIE_NAME = "claspo_vday"

// Short-window deduplication for React re-renders / duplicate navigation fires (10 seconds)
const recentVisitKeys = new Map<string, number>()

function isDuplicateRecentVisit(visitorId: string, page: string): boolean {
  const now = Date.now()
  const key = `${visitorId}:${page}`
  const prev = recentVisitKeys.get(key)
  if (prev && now - prev < 10_000) {
    return true
  }
  recentVisitKeys.set(key, now)
  if (recentVisitKeys.size > 1000) {
    for (const [k, ts] of recentVisitKeys.entries()) {
      if (now - ts > 30_000) recentVisitKeys.delete(k)
    }
  }
  return false
}

export async function POST(request: Request) {
  const { success } = rateLimit(request, {
    key: "storefront-visit",
    limit: 60,
    windowMs: 60_000,
  })
  if (!success) {
    return NextResponse.json({ counted: false, reason: "rate_limited" }, { status: 429 })
  }

  try {
    const userAgent = request.headers.get("user-agent") || ""
    if (!userAgent || BOT_UA_REGEX.test(userAgent)) {
      return NextResponse.json({ counted: false, reason: "bot_excluded" })
    }

    const body = await request.json().catch(() => ({}))
    const parsed = visitSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ counted: false, reason: "invalid_payload" }, { status: 400 })
    }

    const page = parsed.data.page
    if (
      page.startsWith("/secure-product-manager") ||
      page.startsWith("/secure-product-login") ||
      page.startsWith("/api/")
    ) {
      return NextResponse.json({ counted: false, reason: "internal_excluded" })
    }

    const cookieStore = await cookies()
    const pmToken = cookieStore.get(PM_COOKIE_NAME)?.value
    if (pmToken && verifyPMSessionToken(pmToken)) {
      return NextResponse.json({ counted: false, reason: "pm_excluded" })
    }

    const todayIST = getISTDateKey()
    let visitorId = cookieStore.get(VISITOR_COOKIE_NAME)?.value
    const lastVisitDay = cookieStore.get(VISITOR_DAY_COOKIE_NAME)?.value
    const isNewVisitorId = !visitorId
    if (!visitorId) {
      visitorId = crypto.randomUUID()
    }

    if (isDuplicateRecentVisit(visitorId, page)) {
      return NextResponse.json({ counted: false, reason: "deduplicated" })
    }

    const isUniqueVisitor = isNewVisitorId || lastVisitDay !== todayIST
    await recordDailyVisit({ isUniqueVisitor })

    const response = NextResponse.json({ counted: true, unique: isUniqueVisitor })
    const isSecure = isSecureRequest(request)

    if (isNewVisitorId) {
      response.cookies.set({
        name: VISITOR_COOKIE_NAME,
        value: visitorId,
        httpOnly: true,
        secure: isSecure,
        sameSite: "lax",
        path: "/",
        maxAge: 365 * 24 * 60 * 60,
      })
    }

    if (lastVisitDay !== todayIST) {
      response.cookies.set({
        name: VISITOR_DAY_COOKIE_NAME,
        value: todayIST,
        httpOnly: true,
        secure: isSecure,
        sameSite: "lax",
        path: "/",
        maxAge: 2 * 24 * 60 * 60,
      })
    }

    return response
  } catch (err) {
    console.warn("POST /api/analytics/visit error:", err instanceof Error ? err.message : err)
    return NextResponse.json({ counted: false }, { status: 200 })
  }
}

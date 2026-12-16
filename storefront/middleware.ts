import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { canAccessPMApiPath, canAccessPMPath, parsePMRoles, type PMRole } from "@/lib/pm-roles"

const PM_COOKIE_NAME = "claspo_pm_session"

function base64UrlToUint8Array(base64url: string): Uint8Array {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/")
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=")
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function decodeBase64UrlJson<T>(base64url: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(base64url)
    const text = new TextDecoder().decode(bytes)
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

async function verifyPMCookieEdge(token: string | undefined): Promise<{ valid: boolean; roles: PMRole[] }> {
  if (!token || !token.includes(".")) return { valid: false, roles: [] }
  const parts = token.split(".")
  if (parts.length !== 2) return { valid: false, roles: [] }
  const [payload, signature] = parts
  if (!payload || !signature) return { valid: false, roles: [] }

  const secret = process.env.PRODUCT_MANAGER_SESSION_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret || secret.trim().length < 16) return { valid: false, roles: [] }

  try {
    const enc = new TextEncoder()
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    )

    const sigBytes = base64UrlToUint8Array(signature)
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes as BufferSource, enc.encode(payload))
    if (!valid) return { valid: false, roles: [] }

    const session = decodeBase64UrlJson<{
      role?: string
      roles?: string[]
      email?: string
      managerId?: string
      tokenVersion?: number
      expiresAt?: number
    }>(payload)

    if (!session) return { valid: false, roles: [] }
    const now = Math.floor(Date.now() / 1000)
    if (!session.expiresAt || session.expiresAt < now) return { valid: false, roles: [] }
    const roles = Array.isArray(session.roles)
      ? parsePMRoles(session.roles.join(","))
      : parsePMRoles(session.role)
    if (roles.length === 0) return { valid: false, roles: [] }
    if (!session.email || !session.managerId) return { valid: false, roles: [] }
    if (typeof session.tokenVersion !== "number" || session.tokenVersion < 1) {
      return { valid: false, roles: [] }
    }

    return { valid: true, roles }
  } catch {
    return { valid: false, roles: [] }
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (
    pathname === "/api/product-manager/auth/login" ||
    pathname === "/api/product-manager/auth/logout" ||
    pathname === "/api/product-manager/auth/forgot-password" ||
    pathname === "/api/product-manager/auth/reset-password"
  ) {
    return NextResponse.next()
  }

  const token = request.cookies.get(PM_COOKIE_NAME)?.value
  const { valid, roles } = await verifyPMCookieEdge(token)

  if (!valid) {
    if (pathname.startsWith("/api/product-manager")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    const loginUrl = new URL("/secure-product-login?error=unauthorized", request.url)
    return NextResponse.redirect(loginUrl)
  }

  if (pathname.startsWith("/api/product-manager")) {
    if (!canAccessPMApiPath(roles, pathname)) {
      return NextResponse.json(
        { error: "Forbidden: your account does not have permission for this resource." },
        { status: 403 }
      )
    }
  } else if (pathname.startsWith("/secure-product-manager")) {
    if (!canAccessPMPath(roles, pathname)) {
      return NextResponse.redirect(new URL("/secure-product-manager", request.url))
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: ["/secure-product-manager/:path*", "/api/product-manager/:path*"],
}

/**
 * @file lib/pm-auth.ts
 * @description Dedicated private authentication service for CLASPO Product Management Portal.
 *
 * Security Architecture:
 * - Authorized manager account stored in Google Sheets (ProductManagers tab) with bcrypt hash
 * - No hardcoded credentials, password hashes, or fallback secrets
 * - Cryptographically signed HTTP-only, SameSite=Lax, Secure (in prod/HTTPS) session cookies
 * - 8-hour session expiration + server-side tokenVersion invalidation on logout
 * - Rate limiting for failed authentication attempts (per IP and per email)
 * - Strict separation from customer NextAuth sessions
 */

import crypto from "crypto"
import bcrypt from "bcryptjs"
import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import {
  getAllProductManagers,
  getProductManagerByEmail,
  updateProductManager,
  type ProductManager,
} from "@/lib/sheets"
import { hasPMRole, parsePMRoles, type PMRole } from "@/lib/pm-roles"

export const PM_COOKIE_NAME = "claspo_pm_session"
const SESSION_DURATION_SECONDS = 8 * 60 * 60 // 8 hours
const RATE_LIMIT_MAX_ATTEMPTS = 5
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000 // 15 minutes
// Valid bcrypt format dummy hash used for constant-time rejection when account is missing
const DUMMY_BCRYPT_HASH = "$2b$10$CwTycUXWue0Thq9StjUM0uJ8vfu9vMbMSHkDqTAF47UMebfHaciFI"
const ENV_MANAGER_ID = "pm_env_super_admin"

function getEnvSpecialManager(): {
  managerId: string
  email: string
  passwordHash: string
  role: string
  roles: PMRole[]
  tokenVersion: number
} | null {
  const email = (process.env.PM_MANAGER_EMAIL || process.env.PRODUCT_MANAGER_EMAIL || "")
    .trim()
    .toLowerCase()
  const passwordHash = (
    process.env.PM_MANAGER_PASSWORD_HASH ||
    process.env.PRODUCT_MANAGER_PASSWORD_HASH ||
    ""
  )
    .replace(/^["']|["']$/g, "")
    .replace(/\\\$/g, "$")
    .trim()

  if (!email || !passwordHash) return null
  return {
    managerId: ENV_MANAGER_ID,
    email,
    passwordHash,
    role: "super_admin",
    roles: ["super_admin"],
    tokenVersion: 1,
  }
}

export interface PMSession {
  managerId: string
  email: string
  role: string
  roles: PMRole[]
  tokenVersion: number
  issuedAt: number
  expiresAt: number
}

// In-memory rate limiting map for login attempts: key -> { count, resetAt }
const loginAttempts = new Map<string, { count: number; resetAt: number }>()

function getSecretKey(): string {
  const secret = process.env.PRODUCT_MANAGER_SESSION_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret || secret.trim().length < 16) {
    throw new Error(
      "Missing or weak PRODUCT_MANAGER_SESSION_SECRET / NEXTAUTH_SECRET environment variable."
    )
  }
  return secret
}

/**
 * Sign session data with HMAC-SHA256
 */
export function signPMSession(session: PMSession): string {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url")
  const hmac = crypto.createHmac("sha256", getSecretKey())
  hmac.update(payload)
  const signature = hmac.digest("base64url")
  return `${payload}.${signature}`
}

/**
 * Verify and decode session token signature and expiration
 */
export function verifyPMSessionToken(token: string): PMSession | null {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return null
  }

  const parts = token.split(".")
  if (parts.length !== 2) return null
  const [payload, signature] = parts
  if (!payload || !signature) return null

  let expectedSig: string
  try {
    const hmac = crypto.createHmac("sha256", getSecretKey())
    hmac.update(payload)
    expectedSig = hmac.digest("base64url")
  } catch {
    return null
  }

  // Constant-time comparison to prevent timing attacks
  const sigBuffer = Buffer.from(signature)
  const expectedBuffer = Buffer.from(expectedSig)

  if (sigBuffer.length !== expectedBuffer.length) {
    return null
  }

  if (!crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
    return null
  }

  try {
    const session: PMSession = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
    const now = Math.floor(Date.now() / 1000)

    if (!session.expiresAt || session.expiresAt < now) {
      return null // Expired
    }

    const roles = Array.isArray(session.roles)
      ? parsePMRoles(session.roles.join(","))
      : parsePMRoles(session.role)
    if (roles.length === 0) {
      return null
    }
    session.roles = roles

    if (!session.email || typeof session.email !== "string" || !session.managerId) {
      return null
    }

    if (typeof session.tokenVersion !== "number" || session.tokenVersion < 1) {
      return null
    }

    return session
  } catch {
    return null
  }
}

function getRateLimitKeys(ip: string, email?: string): string[] {
  const keys = [`ip:${ip || "unknown"}`]
  if (email) {
    keys.push(`email:${email.trim().toLowerCase()}`)
  }
  return keys
}

/**
 * Check login rate limiting (max 5 failed attempts per 15 minutes per IP or email)
 */
export function checkPMLoginRateLimit(
  ip: string,
  email?: string
): { allowed: boolean; remainingSeconds?: number } {
  const now = Date.now()

  for (const key of getRateLimitKeys(ip, email)) {
    const entry = loginAttempts.get(key)
    if (!entry) continue

    if (now > entry.resetAt) {
      loginAttempts.delete(key)
      continue
    }

    if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
      return {
        allowed: false,
        remainingSeconds: Math.ceil((entry.resetAt - now) / 1000),
      }
    }
  }

  return { allowed: true }
}

export function recordFailedPMLoginAttempt(ip: string, email?: string): void {
  const now = Date.now()
  for (const key of getRateLimitKeys(ip, email)) {
    const entry = loginAttempts.get(key)
    if (!entry || now > entry.resetAt) {
      loginAttempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    } else {
      entry.count += 1
    }
  }
}

export function clearPMLoginAttempts(ip: string, email?: string): void {
  for (const key of getRateLimitKeys(ip, email)) {
    loginAttempts.delete(key)
  }
}

/**
 * Validate submitted credentials against the ProductManagers database table
 */
export async function authenticateProductManager(
  email: string,
  pass: string,
  ip = "unknown"
): Promise<{ success: boolean; error?: string; session?: PMSession }> {
  const cleanEmail = email.trim().toLowerCase()
  const rateLimit = checkPMLoginRateLimit(ip, cleanEmail)
  if (!rateLimit.allowed) {
    return {
      success: false,
      error: `Too many failed login attempts. Please try again in ${rateLimit.remainingSeconds} seconds.`,
    }
  }

  const envManager = getEnvSpecialManager()
  if (envManager && cleanEmail === envManager.email) {
    const isValidEnvPassword = await bcrypt
      .compare(pass, envManager.passwordHash)
      .catch(() => false)

    if (!isValidEnvPassword) {
      console.warn(`[PM Auth] Password verification failed (${envManager.managerId}).`)
      recordFailedPMLoginAttempt(ip, cleanEmail)
      return { success: false, error: "Invalid credentials or unauthorized account." }
    }

    clearPMLoginAttempts(ip, cleanEmail)
    console.info(`[PM Auth] Authenticated special env manager (${envManager.managerId}).`)
    const now = Math.floor(Date.now() / 1000)
    return {
      success: true,
      session: {
        managerId: envManager.managerId,
        email: envManager.email,
        role: envManager.role,
        roles: envManager.roles,
        tokenVersion: envManager.tokenVersion,
        issuedAt: now,
        expiresAt: now + SESSION_DURATION_SECONDS,
      },
    }
  }

  let manager: ProductManager | null = null
  try {
    getAllProductManagers.invalidate()
    manager = await getProductManagerByEmail(cleanEmail)
  } catch (err: any) {
    console.error(
      "[PM Auth] Database lookup failed:",
      err?.message || "Unknown Google Sheets error"
    )
    return {
      success: false,
      error: "Unable to verify manager credentials due to a database connection error.",
    }
  }

  const roles = manager ? parsePMRoles(manager.role) : []

  const isAuthorizedAccount =
    Boolean(manager) &&
    manager!.isActive &&
    roles.length > 0 &&
    Boolean(manager!.passwordHash)

  // Always run bcrypt.compare to avoid timing side-channels that reveal account existence
  const hashToCompare = isAuthorizedAccount ? manager!.passwordHash : DUMMY_BCRYPT_HASH
  const isValidPassword = await bcrypt.compare(pass, hashToCompare).catch(() => false)

  if (!isAuthorizedAccount || !isValidPassword) {
    if (!manager) {
      console.warn("[PM Auth] Rejected login: no matching account found in ProductManagers.")
    } else if (!manager.isActive) {
      console.warn(`[PM Auth] Rejected login: account inactive (${manager.managerId}).`)
    } else if (roles.length === 0) {
      console.warn(`[PM Auth] Rejected login: no valid roles assigned (${manager.managerId}).`)
    } else if (!manager.passwordHash) {
      console.warn(`[PM Auth] Rejected login: missing password hash (${manager.managerId}).`)
    } else if (!isValidPassword) {
      console.warn(`[PM Auth] Rejected login: password verification failed (${manager.managerId}).`)
    }
    recordFailedPMLoginAttempt(ip, cleanEmail)
    return { success: false, error: "Invalid credentials or unauthorized account." }
  }

  console.info(`[PM Auth] Authenticated manager (${manager!.managerId}).`)

  clearPMLoginAttempts(ip, cleanEmail)

  const nowIso = new Date().toISOString()
  updateProductManager(manager!.managerId, { lastLoginAt: nowIso }).catch(() => {})

  const now = Math.floor(Date.now() / 1000)
  const session: PMSession = {
    managerId: manager!.managerId,
    email: manager!.email,
    role: manager!.role,
    roles,
    tokenVersion: manager!.tokenVersion,
    issuedAt: now,
    expiresAt: now + SESSION_DURATION_SECONDS,
  }

  return { success: true, session }
}

/**
 * Helper to get current manager session in server components or route handlers.
 * Verifies both HMAC signature/expiration and active DB record + tokenVersion.
 */
export async function getProductManagerSession(): Promise<PMSession | null> {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(PM_COOKIE_NAME)?.value
    if (!token) return null

    const session = verifyPMSessionToken(token)
    if (!session) return null

    const envManager = getEnvSpecialManager()
    if (
      envManager &&
      session.managerId === envManager.managerId &&
      session.email.toLowerCase() === envManager.email
    ) {
      return {
        ...session,
        role: envManager.role,
        roles: envManager.roles,
      }
    }

    const manager = await getProductManagerByEmail(session.email).catch(() => null)
    const liveRoles = manager ? parsePMRoles(manager.role) : []
    if (
      !manager ||
      !manager.isActive ||
      liveRoles.length === 0 ||
      manager.tokenVersion !== session.tokenVersion
    ) {
      return null
    }

    return {
      ...session,
      role: manager.role,
      roles: liveRoles,
    }
  } catch {
    return null
  }
}

/**
 * Enforce authentication + optional role check for PM API routes.
 */
export async function requirePMSession(
  allowedRoles?: readonly PMRole[]
): Promise<{ session: PMSession; errorResponse?: never } | { session?: never; errorResponse: NextResponse }> {
  const session = await getProductManagerSession()
  if (!session) {
    return { errorResponse: NextResponse.json({ error: "Unauthorized access" }, { status: 401 }) }
  }
  if (allowedRoles && allowedRoles.length > 0 && !hasPMRole(session.roles, allowedRoles)) {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: your account does not have permission for this action." },
        { status: 403 }
      ),
    }
  }
  return { session }
}

/**
 * Invalidate all active sessions for the current manager by bumping tokenVersion in DB.
 */
export async function invalidateProductManagerSession(session: PMSession): Promise<void> {
  if (session.managerId === ENV_MANAGER_ID) return
  try {
    const manager = await getProductManagerByEmail(session.email)
    if (manager) {
      await updateProductManager(manager.managerId, {
        tokenVersion: (manager.tokenVersion || 1) + 1,
      })
    }
  } catch (err) {
    console.error("Failed to invalidate PM session in database:", err)
  }
}

/**
 * Determine whether the request uses HTTPS (or production non-local deployment)
 */
export function isSecureRequest(request?: Request): boolean {
  if (request) {
    const proto =
      request.headers.get("x-forwarded-proto") ||
      (request.url.startsWith("https:") ? "https" : "http")
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || ""
    const isLocal =
      host.includes("localhost") || host.includes("127.0.0.1") || host.includes("192.168.")
    if (proto === "https" && !isLocal) return true
    if (isLocal && proto !== "https") return false
  }

  return Boolean(
    process.env.NEXTAUTH_URL?.startsWith("https://") ||
      (process.env.NODE_ENV === "production" && process.env.VERCEL === "1")
  )
}

/**
 * Basic CSRF protection: verify Origin/Referer matches Host when present on state-changing requests.
 */
export function isSameOriginRequest(request: Request): boolean {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").trim()
  if (!host) return true

  const origin = request.headers.get("origin")
  if (origin) {
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }

  const referer = request.headers.get("referer")
  if (referer) {
    try {
      return new URL(referer).host === host
    } catch {
      return false
    }
  }

  return true
}

/**
 * Set HTTP-only secure session cookie on a NextResponse
 */
export function setPMSessionCookie(
  response: NextResponse,
  token: string,
  forceSecure?: boolean
): void {
  const isHttps = typeof forceSecure === "boolean" ? forceSecure : isSecureRequest()
  response.cookies.set({
    name: PM_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  })
}

/**
 * Clear the session cookie on logout
 */
export function clearPMSessionCookie(response: NextResponse, forceSecure?: boolean): void {
  const isHttps = typeof forceSecure === "boolean" ? forceSecure : isSecureRequest()
  response.cookies.set({
    name: PM_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  })
}

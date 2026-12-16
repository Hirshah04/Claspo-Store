import crypto from "crypto"
import dns from "dns/promises"

export const OTP_EXPIRY_MS = 10 * 60 * 1000 // 10 minutes
export const MAX_OTP_ATTEMPTS = 5
export const RESEND_COOLDOWN_MS = 60 * 1000 // 60 seconds
export const VERIFIED_TOKEN_TTL_MS = 30 * 60 * 1000 // 30 minutes
export const REG_VERIFIED_COOKIE_NAME = "claspo_reg_verified"

function getVerificationSecret(): string {
  return (
    process.env.NEXTAUTH_SECRET ||
    process.env.PRODUCT_MANAGER_SESSION_SECRET ||
    "claspo_email_verification_fallback_secret_2026"
  )
}

/**
 * Generates a cryptographically secure 6-digit numeric OTP.
 */
export function generateNumericOtp(): string {
  return crypto.randomInt(100000, 1000000).toString()
}

/**
 * Computes a keyed HMAC-SHA256 hash of email + OTP (never store plaintext OTPs).
 */
export function hashEmailOtp(email: string, otp: string): string {
  const cleanEmail = email.trim().toLowerCase()
  return crypto
    .createHmac("sha256", getVerificationSecret())
    .update(`${cleanEmail}:${otp.trim()}`)
    .digest("hex")
}

/**
 * Constant-time comparison of a submitted OTP against a stored HMAC hash.
 */
export function verifyEmailOtpHash(email: string, otp: string, storedHash: string): boolean {
  if (!storedHash || !otp) return false
  const candidate = hashEmailOtp(email, otp)
  const a = Buffer.from(candidate, "hex")
  const b = Buffer.from(storedHash, "hex")
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/**
 * Masks an email address for UI display (e.g. "aa***a@gmail.com").
 */
export function maskEmailAddress(email: string): string {
  const clean = email.trim().toLowerCase()
  const [local, domain] = clean.split("@")
  if (!local || !domain) return clean
  if (local.length <= 2) {
    return `${local[0] || "*"}***@${domain}`
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`
}

/**
 * Checks whether an email domain has valid MX (or fallback A/AAAA) DNS records.
 * Note: DNS/MX checks only validate domain mail-routing capability; actual mailbox
 * control is proven only via OTP delivery and verification.
 */
export async function checkEmailDomainMx(email: string): Promise<{ valid: boolean; reason?: string }> {
  const domain = email.trim().toLowerCase().split("@")[1]
  if (!domain || !domain.includes(".")) {
    return { valid: false, reason: "Invalid email domain." }
  }

  const withTimeout = <T>(promise: Promise<T>, ms = 3000): Promise<T> =>
    Promise.race([
      promise,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("DNS_TIMEOUT")), ms)),
    ])

  try {
    const mx = await withTimeout(dns.resolveMx(domain))
    if (Array.isArray(mx) && mx.length > 0) {
      return { valid: true }
    }
  } catch (err: any) {
    if (err?.message === "DNS_TIMEOUT") {
      // Do not falsely block on transient DNS timeouts
      return { valid: true }
    }
    const code = err?.code
    if (code === "ENOTFOUND") {
      return { valid: false, reason: "Email domain does not exist. Please check for typos." }
    }
  }

  // RFC 5321 fallback: domains without MX may accept mail via A/AAAA
  try {
    const a = await withTimeout(dns.resolve4(domain))
    if (Array.isArray(a) && a.length > 0) return { valid: true }
  } catch {}

  try {
    const aaaa = await withTimeout(dns.resolve6(domain))
    if (Array.isArray(aaaa) && aaaa.length > 0) return { valid: true }
  } catch {}

  return {
    valid: false,
    reason: "This email domain does not appear to accept emails. Please use a valid email address.",
  }
}

export interface SignedVerificationPayload {
  verificationId: string
  email: string
  exp: number
}

export function signVerifiedEmailToken(payload: SignedVerificationPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url")
  const sig = crypto
    .createHmac("sha256", getVerificationSecret())
    .update(encoded)
    .digest("base64url")
  return `${encoded}.${sig}`
}

export function verifySignedEmailToken(token: string): SignedVerificationPayload | null {
  if (!token || typeof token !== "string" || !token.includes(".")) return null
  const [encoded, sig] = token.split(".")
  if (!encoded || !sig) return null

  const expectedSig = crypto
    .createHmac("sha256", getVerificationSecret())
    .update(encoded)
    .digest("base64url")

  const sigBuf = Buffer.from(sig)
  const expectedBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SignedVerificationPayload
    if (!parsed.verificationId || !parsed.email || !parsed.exp) return null
    if (Date.now() > parsed.exp) return null
    return {
      verificationId: String(parsed.verificationId),
      email: String(parsed.email).trim().toLowerCase(),
      exp: Number(parsed.exp),
    }
  } catch {
    return null
  }
}

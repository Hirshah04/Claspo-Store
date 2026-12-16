import type { AuthOptions } from "next-auth"
import GoogleProvider from "next-auth/providers/google"
import CredentialsProvider from "next-auth/providers/credentials"
import bcrypt from "bcryptjs"
import {
  getAllUsers,
  getUserByEmail,
  appendUser,
  updateUser,
  logUserActivity,
  type User,
} from "@/lib/sheets"

function generateUniqueUsernameFromList(base: string, existingUsers: User[]): string {
  const taken = new Set(existingUsers.map((u) => u.username.trim().toLowerCase()).filter(Boolean))
  const cleanBase = base.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase() || "user"
  let candidate = cleanBase
  let counter = 1

  while (taken.has(candidate)) {
    candidate = `${cleanBase}_${Math.random().toString(36).substring(2, 6)}`
    counter++
    if (counter > 20) break
  }
  return candidate
}

let googleSignInLock: Promise<void> = Promise.resolve()
async function withGoogleSignInLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = googleSignInLock
  googleSignInLock = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

const googleClientId = (process.env.GOOGLE_CLIENT_ID ?? "").replace(/^["']|["']$/g, "").trim()
const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? "").replace(/^["']|["']$/g, "").trim()

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    googleClientId &&
      googleClientSecret &&
      !/your_|placeholder|xxxx/i.test(googleClientId) &&
      !/your_|placeholder|xxxx/i.test(googleClientSecret)
  )
}

export const authOptions: AuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }
        const email = credentials.email.trim().toLowerCase()
        const password = credentials.password

        // Authenticate customer from Users sheet in Google Sheets
        try {
          const user = await getUserByEmail(email)
          if (!user || !user.passwordHash) {
            return null
          }
          const isPasswordValid = await bcrypt.compare(password, user.passwordHash)
          if (!isPasswordValid) {
            return null
          }

          // Log successful login activity
          await logUserActivity(
            user.userId,
            "USER_LOGIN",
            `Customer logged in with email ${user.email}`
          ).catch(() => {})

          return {
            id: user.userId,
            email: user.email,
            name: user.fullName,
            username: user.username,
            image: user.profileImage || null,
          }
        } catch (err) {
          console.error("Customer authorize error:", err)
          return null
        }
      },
    }),
    GoogleProvider({
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      authorization: {
        params: {
          prompt: "select_account",
        },
      },
    }),
  ],
  pages: {
    signIn: "/login",
    signOut: "/login",
    error: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        const googleProfile = profile as { email?: string; email_verified?: boolean } | undefined
        const email = (user.email || googleProfile?.email || "").trim().toLowerCase()

        if (!email) {
          console.error("[Auth][Google] Rejected sign-in: missing email from Google profile.")
          return false
        }

        if (googleProfile && googleProfile.email_verified !== true) {
          console.warn("[Auth][Google] Rejected sign-in: Google email is not verified.")
          return false
        }

        try {
          return await withGoogleSignInLock(async () => {
            const allUsers = await getAllUsers()
            const existing = allUsers.find((u) => u.email.toLowerCase() === email)

            if (!existing) {
              const rawBase = user.name ?? email.split("@")[0]
              const uniqueUsername = generateUniqueUsernameFromList(rawBase, allUsers)
              const userId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
              const now = new Date().toISOString()

              await appendUser({
                userId,
                fullName: user.name || "Customer",
                username: uniqueUsername,
                phoneNumber: "",
                email,
                passwordHash: "",
                provider: "google",
                profileImage: user.image || "",
                emailVerified: now,
                createdAt: now,
                updatedAt: now,
              })

              user.id = userId
              user.email = email
              ;(user as any).username = uniqueUsername

              console.info(`[Auth][Google] Created customer account (${userId}).`)
              await logUserActivity(
                userId,
                "USER_REGISTER_GOOGLE",
                `Created account via Google OAuth (${email})`
              ).catch(() => {})
            } else {
              user.id = existing.userId
              user.email = existing.email
              if (existing.fullName) user.name = existing.fullName
              ;(user as any).username = existing.username

              const updates: Partial<User> = {}
              if (user.image && !existing.profileImage) {
                updates.profileImage = user.image
              }
              if (!existing.emailVerified) {
                updates.emailVerified = new Date().toISOString()
              }
              if (Object.keys(updates).length > 0) {
                await updateUser(existing.userId, updates).catch((err) => {
                  console.warn(
                    "[Auth][Google] Non-fatal customer profile update error:",
                    err?.message || err
                  )
                })
              }

              console.info(
                `[Auth][Google] Signed in existing customer (${existing.userId}, provider=${existing.provider}).`
              )
              await logUserActivity(
                existing.userId,
                "USER_LOGIN_GOOGLE",
                `Logged in via Google OAuth (${email})`
              ).catch(() => {})
            }

            return true
          })
        } catch (err: any) {
          console.error(
            "[Auth][Google] Rejected sign-in due to database error:",
            err?.message || "Unknown error"
          )
          return false
        }
      }
      return true
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith("/")) return `${baseUrl}${url}`
      try {
        if (new URL(url).origin === baseUrl) return url
      } catch {
        // fallback to baseUrl
      }
      return baseUrl
    },
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id
        token.username = (user as any).username || ""
        if (user.image) token.picture = user.image
      }

      // If username or valid userId is missing (e.g. initial Google login token), lookup from Users sheet
      if ((!token.username || !token.id || !String(token.id).startsWith("usr_")) && token.email) {
        try {
          const found = await getUserByEmail(token.email)
          if (found) {
            token.id = found.userId
            token.username = found.username
            if (found.fullName) token.name = found.fullName
            if (found.profileImage) token.picture = found.profileImage
          }
        } catch (err) {
          console.error("JWT user lookup error:", err)
        }
      }

      if (trigger === "update" && session) {
        if (session.name) token.name = session.name
        if (session.username) token.username = session.username
        if (session.image) token.picture = session.image
      }
      return token
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).username = token.username || "";
        if (token.picture) session.user.image = token.picture as string;
      }
      return session
    },
  },
  secret: process.env.NEXTAUTH_SECRET || "claspo_secure_auth_secret_production_2026",
}

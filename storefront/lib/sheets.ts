/**
 * @file lib/sheets.ts
 * @description Google Sheets data layer for the CLASPO E-Commerce application.
 *   Acts as the primary database — Users, Orders, User Activity, Password Reset,
 *   Products, Blogs, Inquiries, Quotes, and Subscribers are read from and written
 *   to a Google Spreadsheet via the Google Sheets API v4.
 *
 *   Tabs:
 *     - Users          : userId, fullName, username, phoneNumber, email, passwordHash,
 *                        provider, profileImage, emailVerified, createdAt, updatedAt
 *     - Orders         : orderId, userId, orderNumber, customerName, email, phoneNumber,
 *                        shippingAddress, items, subtotal, shippingCharge, discount,
 *                        totalAmount, paymentMethod, paymentStatus, orderStatus,
 *                        transactionId, createdAt, updatedAt
 *     - User Activity  : activityId, userId, activityType, description, createdAt
 *     - Password Reset : resetId, userId, email, tokenHash, expiresAt, used, createdAt
 *     - Products, Blogs, Inquiries, Quotes, Subscribers
 */

import { google } from "googleapis"
import { calculateEligibleRefundAmount } from "./return-refund"
import { cache } from "react"
import { Category, DEFAULT_CLASPO_CATEGORIES, DEFAULT_CATEGORY_NAMES } from "./categories"
import { buildPaginationMeta, DEFAULT_PAGE_SIZE, type PaginationMeta } from "./pagination"
import {
  formatISTDisplayDate,
  formatISTTime,
  getISTDateKey,
  isTimestampInISTDate,
  parseFlexibleTimestamp,
} from "./ist"

// ── Rate Limiting / Caching ───────────────────────────────────────────────────
// Google Sheets has a 60 requests per minute quota. This wrapper caches results
// in-memory for TTL duration while consolidating concurrent in-flight requests.
function withTTL<T extends (...args: any[]) => Promise<any>>(
  fn: T,
  ttlMs = 60_000
): T & { invalidate: () => void } {
  const cacheMap = new Map<string, { data: any; timestamp: number }>()
  const inflightMap = new Map<string, Promise<any>>()

  const wrapped = (async (...args: any[]) => {
    const key = JSON.stringify(args)
    const cached = cacheMap.get(key)

    if (cached && Date.now() - cached.timestamp < ttlMs) {
      return cached.data
    }

    const inflight = inflightMap.get(key)
    if (inflight) return inflight

    const promise = fn(...args)
      .then((data) => {
        cacheMap.set(key, { data, timestamp: Date.now() })
        inflightMap.delete(key)
        return data
      })
      .catch((err) => {
        inflightMap.delete(key)
        throw err
      })

    inflightMap.set(key, promise)
    return promise
  }) as T & { invalidate: () => void }

  wrapped.invalidate = () => {
    cacheMap.clear()
  }

  return wrapped
}

// Use Node's native Web fetch (undici) instead of gaxios's default node-fetch v3
// so responses expose standard ReadableStream bodies rather than zlib.Gunzip
// streams whose deprecated `bytesRead` getter triggers [DEP0108] in React dev I/O tracing.
const nativeFetch: typeof fetch = (...args) => globalThis.fetch(...args)
google.options({ fetchImplementation: nativeFetch })

// ── Auth & Sheet ID Helpers ───────────────────────────────────────────────────
let cachedAuth: any = null

export function getAuth() {
  if (cachedAuth) return cachedAuth

  const rawKey = process.env.GOOGLE_PRIVATE_KEY ?? ""
  const privateKey = rawKey
    .replace(/^"|"$/g, "")
    .replace(/\\n/g, "\n")
    .trim()

  cachedAuth = new google.auth.GoogleAuth({
    credentials: {
      client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      private_key: privateKey,
    },
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    clientOptions: {
      transporterOptions: {
        fetchImplementation: nativeFetch,
      },
    },
  })

  return cachedAuth
}

export function getSheetId(): string {
  const raw = process.env.GOOGLE_SHEET_ID ?? ""
  const match = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/)
  return match ? match[1] : raw.trim()
}

export function isSheetsConfigured(): boolean {
  const sheetId = getSheetId()
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const key = process.env.GOOGLE_PRIVATE_KEY
  return Boolean(sheetId && email && key)
}

// ── Schema Definitions ────────────────────────────────────────────────────────
export const REQUIRED_SHEETS = {
  Users: [
    "userId",
    "fullName",
    "username",
    "phoneNumber",
    "email",
    "passwordHash",
    "provider",
    "profileImage",
    "emailVerified",
    "createdAt",
    "updatedAt",
  ],
  Orders: [
    "orderId",
    "userId",
    "orderNumber",
    "customerName",
    "email",
    "phoneNumber",
    "shippingAddress",
    "items",
    "subtotal",
    "shippingCharge",
    "discount",
    "totalAmount",
    "paymentMethod",
    "paymentStatus",
    "orderStatus",
    "transactionId",
    "createdAt",
    "updatedAt",
    "acceptedAt",
    "rejectedAt",
    "rejectionReason",
    "packingAt",
    "readyToShipAt",
    "shippingAt",
    "collectedAt",
    "lastStatusUpdatedAt",
    "lastStatusUpdatedBy",
    "deliveryPincode",
    "shippingProvider",
    "shipmentActualWeight",
    "shipmentChargeableWeight",
    "shipmentDimensions",
    "shippingCalculationDate",
    "shipmentId",
    "awbNumber",
    "courierName",
    "shipmentStatus",
    "bookingStatus",
    "bookingDate",
    "pickupDate",
    "deliveryDate",
    "lastTrackingEvent",
    "lastTrackingUpdate",
    "trackingUrl",
    "bookingError",
    "cancellationStatus",
    "cancellationReason",
    "cancellationDate",
    "invoiceNumber",
    "invoiceDate",
    "billingAddress",
    "invoiceSnapshot",
    "customerGstin",
    "couponCode",
    "couponDiscountPercent",
    "couponDiscountAmount",
    "refundStatus",
    "refundMethod",
    "refundAmount",
    "refundTransactionId",
    "refundDate",
    "refundedBy",
    "refundError",
    "cancelledBy",
    "refundId",
    "refundUpiId",
    "refundInitiatedAt",
    "refundEmailStatus",
  ],
  OrderSequence: ["orderId", "allocatedAt"],
  Coupons: [
    "CouponID",
    "CouponCode",
    "DiscountPercentage",
    "ValidFrom",
    "ValidTill",
    "BannerImageURL",
    "BannerImagePublicID",
    "IsPublished",
    "IsEnabled",
    "CreatedAt",
    "UpdatedAt",
    "DistributionType",
    "MaxRecipients",
  ],
  CouponRecipients: [
    "RecipientID",
    "CouponID",
    "CouponCode",
    "CustomerEmail",
    "EmailStatus",
    "SentAt",
    "RedemptionStatus",
    "OrderID",
    "RedeemedAt",
    "CreatedAt",
  ],
  CouponRedemptions: [
    "RedemptionID",
    "CouponID",
    "CouponCode",
    "CustomerEmail",
    "OrderID",
    "DiscountPercentage",
    "DiscountAmount",
    "RedemptionStatus",
    "CreatedAt",
    "ConfirmedAt",
  ],
  ShipmentEvents: [
    "eventId",
    "orderId",
    "awbNumber",
    "eventStatus",
    "eventType",
    "eventLocation",
    "instructions",
    "eventTimestamp",
    "source",
    "createdAt",
  ],
  OrderStatusHistory: [
    "historyId",
    "orderId",
    "previousStatus",
    "newStatus",
    "changedAt",
    "changedBy",
    "remarks",
  ],
  "User Activity": [
    "activityId",
    "userId",
    "activityType",
    "description",
    "createdAt",
  ],
  "Password Reset": [
    "resetId",
    "userId",
    "email",
    "tokenHash",
    "expiresAt",
    "used",
    "createdAt",
  ],
  "Stock Transactions": [
    "transactionId",
    "eventId",
    "orderId",
    "paymentId",
    "productId",
    "productName",
    "colorName",
    "action",
    "quantity",
    "previousStock",
    "updatedStock",
    "status",
    "createdAt",
  ],
  ProductManagers: [
    "managerId",
    "email",
    "passwordHash",
    "role",
    "isActive",
    "tokenVersion",
    "lastLoginAt",
    "createdAt",
    "updatedAt",
  ],
} as const

export const STORE_SHEETS = {
  Categories: [
    "categoryId",
    "categoryName",
    "slug",
    "description",
    "imageUrl",
    "badge",
    "displayOrder",
  ],
  Products: [
    "productId",
    "productName",
    "slug",
    "sku",
    "category",
    "shortDescription",
    "description",
    "price",
    "discountPrice",
    "stock",
    "primaryImage",
    "additionalImages",
    "primaryVideo",
    "additionalVideos",
    "status",
    "createdAt",
    "updatedAt",
    "reviews",
    "howToUse",
    "colors",
    "activeStock",
    "length",
    "width",
    "height",
    "actualWeight",
    "weightUnit",
    "packOptions",
    "hsn",
    "igstRate",
    "cess",
    "grossAmount",
    "discountAmount",
    "taxableValue",
    "igstAmount",
    "cgstAmount",
  ],
  Blogs: [
    "blogId",
    "title",
    "keywords",
    "slug",
    "publishDate",
    "content",
    "metaDescription",
    "imageUrl",
    "imagePublicId",
    "published",
    "createdAt",
    "updatedAt",
  ],
  Inquiries: [
    "id",
    "name",
    "email",
    "subject",
    "message",
    "submittedAt",
    "status",
  ],
  Quotes: [
    "id",
    "name",
    "email",
    "phone",
    "company",
    "application",
    "quantity",
    "description",
    "submittedAt",
    "status",
    "hasAttachment",
  ],
  Subscribers: [
    "id",
    "email",
    "source",
    "submittedAt",
    "status",
  ],
  VisitorEvents: [
    "eventId",
    "page",
    "referrer",
    "utmSource",
    "utmMedium",
    "utmCampaign",
    "timestamp",
  ],
  DailyAnalytics: [
    "dateIST",
    "totalVisits",
    "uniqueVisitors",
    "hourlyVisitsJson",
    "updatedAt",
  ],
  ReturnRequests: [
    "ReturnID",
    "OrderID",
    "CustomerID",
    "ProductID",
    "PackID",
    "ReturnQuantity",
    "ReturnReason",
    "ReturnDescription",
    "SupportingImages",
    "RequestedAmount",
    "ApprovedAmount",
    "ReturnStatus",
    "ManagerRemarks",
    "CreatedAt",
    "UpdatedAt",
    "RequestType",
  ],
  CustomerWallet: [
    "CustomerID",
    "AvailableBalance",
    "UpdatedAt",
  ],
  WalletTransactions: [
    "TransactionID",
    "CustomerID",
    "TransactionType",
    "Amount",
    "ReferenceID",
    "OrderID",
    "Description",
    "CreatedAt",
  ],
  EmailVerifications: [
    "VerificationID",
    "Email",
    "OtpHash",
    "Attempts",
    "MaxAttempts",
    "Status",
    "LastSentAt",
    "ExpiresAt",
    "VerifiedAt",
    "CreatedAt",
  ],
  Notifications: [
    "NotificationID",
    "Type",
    "Title",
    "Message",
    "OrderID",
    "CustomerName",
    "IsRead",
    "CreatedAt",
    "ReadAt",
  ],
} as const

export type EmailVerificationStatus = "Pending" | "Verified" | "Expired" | "Consumed"

export interface EmailVerificationRecord {
  rowIndex?: number
  verificationId: string
  email: string
  otpHash: string
  attempts: number
  maxAttempts: number
  status: EmailVerificationStatus
  lastSentAt: string
  expiresAt: string
  verifiedAt: string
  createdAt: string
}

export type PmNotificationType = "ORDER_PLACED" | "CANCELLATION_REQUESTED" | "ORDER_CANCELLED"

export interface PmNotificationRecord {
  rowIndex?: number
  notificationId: string
  type: PmNotificationType
  title: string
  message: string
  orderId: string
  customerName: string
  isRead: boolean
  createdAt: string
  readAt: string
}

// ── Types ─────────────────────────────────────────────────────────────────────
export interface User {
  rowIndex?: number
  userId: string
  fullName: string
  username: string
  phoneNumber: string
  email: string
  passwordHash: string
  provider: "credentials" | "google"
  profileImage: string
  emailVerified: string
  createdAt: string
  updatedAt: string
}

// Backward compatibility alias for customer references
export type Customer = User

export interface ProductManager {
  rowIndex?: number
  managerId: string
  email: string
  passwordHash: string
  role: string
  isActive: boolean
  tokenVersion: number
  lastLoginAt: string
  createdAt: string
  updatedAt: string
}

export interface Order {
  rowIndex?: number
  orderId: string
  userId: string
  orderNumber: string
  customerName: string
  email: string
  phoneNumber: string
  shippingAddress: string
  items: string
  product: string // alias for UI compatibility
  subtotal: number
  shippingCharge: number
  discount: number
  totalAmount: number
  amount: number // alias for UI compatibility
  paymentMethod: string
  paymentStatus: string
  orderStatus: string
  status: string // alias for UI compatibility
  transactionId: string
  createdAt: string
  updatedAt: string
  comments?: string
  updatedBy?: string
  // Extended fields for order management & tracking
  acceptedAt?: string
  rejectedAt?: string
  rejectionReason?: string
  packingAt?: string
  readyToShipAt?: string
  shippingAt?: string
  collectedAt?: string
  lastStatusUpdatedAt?: string
  lastStatusUpdatedBy?: string
  // Delhivery shipping integration fields
  deliveryPincode?: string
  shippingProvider?: string
  shipmentActualWeight?: number
  shipmentChargeableWeight?: number
  shipmentDimensions?: string
  shippingCalculationDate?: string
  // Delhivery One shipment booking & tracking fields
  shipmentId?: string
  awbNumber?: string
  courierName?: string
  shipmentStatus?: string
  bookingStatus?: string
  bookingDate?: string
  pickupDate?: string
  deliveryDate?: string
  lastTrackingEvent?: string
  lastTrackingUpdate?: string
  trackingUrl?: string
  bookingError?: string
  cancellationStatus?: string
  cancellationReason?: string
  cancellationDate?: string
  // GST Tax Invoice fields
  invoiceNumber?: string
  invoiceDate?: string
  billingAddress?: string
  invoiceSnapshot?: string
  customerGstin?: string
  // Optional coupon fields (if saved on order)
  couponCode?: string
  couponDiscountPercent?: number
  couponDiscountAmount?: number
  // Admin cancellation & refund tracking fields
  refundStatus?: string
  refundMethod?: string
  refundAmount?: number
  refundTransactionId?: string
  refundDate?: string
  refundedBy?: string
  refundError?: string
  cancelledBy?: string
  refundId?: string
  refundUpiId?: string
  refundInitiatedAt?: string
  refundEmailStatus?: string
}

export interface CouponRecord {
  rowIndex?: number
  couponId: string
  couponCode: string
  discountPercentage: number
  validFrom: string
  validTill: string
  bannerImageUrl: string
  bannerImagePublicId: string
  isPublished: boolean
  isEnabled: boolean
  createdAt: string
  updatedAt: string
  distributionType: "Public" | "Personal"
  maxRecipients: number
}

export interface CouponRecipientRecord {
  rowIndex?: number
  recipientId: string
  couponId: string
  couponCode: string
  customerEmail: string
  emailStatus: "Pending" | "Sent" | "Failed"
  sentAt: string
  redemptionStatus: "Unused" | "Redeemed"
  orderId: string
  redeemedAt: string
  createdAt: string
}

export interface CouponRedemptionRecord {
  rowIndex?: number
  redemptionId: string
  couponId: string
  couponCode: string
  customerEmail: string
  orderId: string
  discountPercentage: number
  discountAmount: number
  redemptionStatus: "Reserved" | "Used" | "Released"
  createdAt: string
  confirmedAt: string
}

export interface ShipmentEventRecord {
  rowIndex?: number
  eventId: string
  orderId: string
  awbNumber: string
  eventStatus: string
  eventType: string
  eventLocation: string
  instructions: string
  eventTimestamp: string
  source: string
  createdAt: string
}

export interface OrderStatusHistoryItem {
  rowIndex?: number
  historyId: string
  orderId: string
  previousStatus: string
  newStatus: string
  changedAt: string
  changedBy: string
  remarks?: string
}

export interface UserActivityRecord {
  rowIndex?: number
  activityId: string
  userId: string
  activityType: string
  description: string
  createdAt: string
}

export interface PasswordResetRecord {
  rowIndex?: number
  resetId: string
  userId: string
  email: string
  tokenHash: string
  expiresAt: string
  used: string
  createdAt: string
}

export interface ProductMediaItem {
  id?: string
  url: string
  publicId?: string
  width?: number
  height?: number
  isPrimary?: boolean
}

export interface ProductVideoItem {
  id?: string
  url: string
  publicId?: string
  thumbnail?: string
  duration?: number
  title?: string
}

export interface ProductReviewItem {
  id: string
  productId?: string
  customerId?: string
  reviewerName: string
  reviewerEmail?: string
  orderId?: string
  verified?: boolean
  title: string
  description: string
  rating: number
  createdAt?: string
}

export interface ProductHowToStep {
  id: string
  stepNumber: number
  title?: string
  instruction: string
}

export interface ProductColorVariant {
  id: string
  name: string
  hex: string
  available: boolean
  activeStock?: number | null
  stock?: number | null
}

export interface ProductPackOption {
  id: string
  quantity: number
  label: string
  status?: "Active" | "Inactive"
  price: number
  discountPrice?: number | null
  grossAmount?: number | null
  discountAmount?: number | null
  discountPercent?: number | null
  taxableValue?: number | null
  igstRate?: number | null
  igstAmount?: number | null
  cgstAmount?: number | null
  cess?: number | null
  available: boolean
  activeStock?: number | null
  stock?: number | null
  length?: number | null
  width?: number | null
  height?: number | null
  actualWeight?: number | null
  weightUnit?: "g" | "kg" | null
}

export type { Category } from "./categories"
export { DEFAULT_CLASPO_CATEGORIES, DEFAULT_CATEGORY_NAMES } from "./categories"

export interface Product {
  rowIndex?: number
  id: string              // productId (e.g. prod_...)
  productId?: string       // alias for clarity
  name: string            // productName
  productName?: string     // alias
  slug?: string           // slug
  handle: string          // URL slug (backward compatible)
  sku?: string            // SKU
  partNumber?: string     // alias to sku
  category: string
  shortDescription?: string
  description: string
  price: number           // Regular price
  discountPrice?: number | null  // Discounted price
  activeStock?: number    // Manager-set physical stock quantity
  stock?: number          // Passive Stock = activeStock - reserved quantity (never goes negative)
  inStock: boolean        // Stock status (stock > 0 and status === 'Active')
  imageUrl: string        // Primary image URL (backward compatible)
  primaryImage?: string
  additionalImages?: ProductMediaItem[]
  primaryVideo?: string
  additionalVideos?: ProductVideoItem[]
  reviews?: ProductReviewItem[]
  howToUse?: ProductHowToStep[]
  colors?: ProductColorVariant[]
  packOptions?: ProductPackOption[]
  averageRating?: number
  reviewCount?: number
  status?: "Active" | "Inactive" | string
  createdAt?: string
  updatedAt?: string
  // Delhivery shipping & package dimensions
  length?: number
  width?: number
  height?: number
  actualWeight?: number
  weightUnit?: "g" | "kg" | string
  // GST & Tax details
  hsn?: string
  igstRate?: number
  cess?: number
  grossAmount?: number
  discountAmount?: number
  taxableValue?: number
  igstAmount?: number
  cgstAmount?: number
}

export interface Blog {
  rowIndex?: number
  blogId: string
  title: string
  keywords: string
  slug: string
  publishDate: string
  content: string
  metaDescription: string
  imageUrl: string
  imagePublicId: string
  published: boolean
  createdAt: string
  updatedAt: string
}

export interface Inquiry {
  rowIndex?: number
  id: string
  name: string
  email: string
  subject: string
  message: string
  submittedAt: string
  status: string
}

export interface Quote {
  rowIndex?: number
  id: string
  name: string
  email: string
  phone: string
  company: string
  application: string
  quantity: string
  description: string
  submittedAt: string
  status: string
  hasAttachment?: string
}

export interface Subscriber {
  rowIndex?: number
  id: string
  email: string
  source: string
  submittedAt: string
  status: string
}

export interface VisitorEvent {
  page: string
  referrer: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
}

export function columnIndexToLetter(colIndex: number): string {
  let temp: number
  let letter = ""
  let n = colIndex
  while (n > 0) {
    temp = (n - 1) % 26
    letter = String.fromCharCode(temp + 65) + letter
    n = Math.floor((n - temp - 1) / 26)
  }
  return letter || "A"
}

// ── Database Initialization (Auto-Create Tabs & Headers) ──────────────────────
let dbInitPromise: Promise<void> | null = null

export async function ensureAllSheetsInitialized(): Promise<void> {
  if (dbInitPromise) return dbInitPromise

  dbInitPromise = (async () => {
    if (!isSheetsConfigured()) {
      return
    }

    try {
      const auth = getAuth()
      const sheets = google.sheets({ version: "v4", auth })
      const spreadsheetId = getSheetId()

      const meta = await sheets.spreadsheets.get({ spreadsheetId })
      const existingSheetList = meta.data.sheets ?? []
      const existingTitles = new Set(existingSheetList.map((s) => s.properties?.title ?? ""))

      const allDefinitions: Record<string, readonly string[]> = {
        ...REQUIRED_SHEETS,
        ...STORE_SHEETS,
      }

      const sheetsToCreate: string[] = []
      for (const title of Object.keys(allDefinitions)) {
        if (!existingTitles.has(title)) {
          sheetsToCreate.push(title)
        }
      }

      // Add missing sheets in batch (safe against concurrent multi-worker initializations)
      if (sheetsToCreate.length > 0) {
        try {
          await sheets.spreadsheets.batchUpdate({
            spreadsheetId,
            requestBody: {
              requests: sheetsToCreate.map((title) => ({
                addSheet: { properties: { title } },
              })),
            },
          })
        } catch (addErr: any) {
          const msg = String(addErr?.message || addErr?.cause?.message || "")
          if (!msg.includes("already exists")) {
            throw addErr
          }
        }
      }

      // Populate header row for each tab if not already present (using single batchGet for efficiency)
      const allTitles = Object.keys(allDefinitions)
      const headerBatch = await sheets.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges: allTitles.map((t) => `${t}!1:1`),
      })
      const valueRanges = headerBatch.data.valueRanges || []

      for (let i = 0; i < allTitles.length; i++) {
        const title = allTitles[i]
        const columns = allDefinitions[title]
        const currentHeaders = valueRanges[i]?.values?.[0] ?? []

        // Ensure grid has enough columns before updating header ranges
        const sheetObj = existingSheetList.find((s) => s.properties?.title === title)
        const currentColCount = sheetObj?.properties?.gridProperties?.columnCount ?? 26
        if (currentColCount < columns.length && sheetObj?.properties?.sheetId !== undefined) {
          try {
            await sheets.spreadsheets.batchUpdate({
              spreadsheetId,
              requestBody: {
                requests: [
                  {
                    updateSheetProperties: {
                      properties: {
                        sheetId: sheetObj.properties.sheetId,
                        gridProperties: {
                          columnCount: Math.max(columns.length + 10, 40),
                        },
                      },
                      fields: "gridProperties.columnCount",
                    },
                  },
                ],
              },
            })
          } catch {
            // ignore if already expanded or concurrent
          }
        }

        if (currentHeaders.length === 0) {
          await sheets.spreadsheets.values.update({
            spreadsheetId,
            range: `${title}!A1:${columnIndexToLetter(columns.length)}1`,
            valueInputOption: "RAW",
            requestBody: {
              values: [columns as string[]],
            },
          })
        } else if (currentHeaders.length < columns.length) {
          const startCol = columnIndexToLetter(currentHeaders.length + 1)
          const endCol = columnIndexToLetter(columns.length)
          await sheets.spreadsheets.values.update({
            spreadsheetId,
            range: `${title}!${startCol}1:${endCol}1`,
            valueInputOption: "RAW",
            requestBody: {
              values: [columns.slice(currentHeaders.length) as string[]],
            },
          })
        }
      }

      // If default "Sheet1" exists and our main sheets are initialized, remove empty Sheet1
      const sheet1 = existingSheetList.find((s) => s.properties?.title === "Sheet1")
      if (sheet1 && sheet1.properties?.sheetId !== undefined) {
        const sheet1Check = await sheets.spreadsheets.values.get({
          spreadsheetId,
          range: "Sheet1!A1:B2",
        })
        const hasData = (sheet1Check.data.values?.length ?? 0) > 0
        if (!hasData && existingSheetList.length > 1) {
          try {
            await sheets.spreadsheets.batchUpdate({
              spreadsheetId,
              requestBody: {
                requests: [{ deleteSheet: { sheetId: sheet1.properties.sheetId } }],
              },
            })
          } catch {
            // Ignore if Sheet1 is the only sheet or cannot be deleted
          }
        }
      }
    } catch (err) {
      console.error("ensureAllSheetsInitialized error:", err)
      dbInitPromise = null
    }
  })()

  return dbInitPromise
}

// ── Users / Customer Management (Google Sheets) ───────────────────────────────
export async function getAllUsers(): Promise<User[]> {
  if (!isSheetsConfigured()) {
    return []
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Users!A2:K",
  })

  const rows = res.data.values ?? []
  return rows
    .map((r, i) => ({
      rowIndex: i + 2,
      userId: r[0] ?? "",
      fullName: r[1] ?? "",
      username: r[2] ?? "",
      phoneNumber: r[3] ?? "",
      email: (r[4] ?? "").toLowerCase(),
      passwordHash: r[5] ?? "",
      provider: (r[6] ?? "credentials") as "credentials" | "google",
      profileImage: r[7] ?? "",
      emailVerified: r[8] ?? "",
      createdAt: r[9] ?? "",
      updatedAt: r[10] ?? "",
    }))
    .filter((u) => u.userId !== "")
}

export async function getUserByEmail(email: string): Promise<User | null> {
  const cleanEmail = email.trim().toLowerCase()
  const users = await getAllUsers()
  return users.find((u) => u.email.toLowerCase() === cleanEmail) || null
}

export async function getUserByUsername(username: string): Promise<User | null> {
  const cleanUsername = username.trim().toLowerCase()
  const users = await getAllUsers()
  return users.find((u) => u.username.toLowerCase() === cleanUsername) || null
}

export async function getUserById(userId: string): Promise<User | null> {
  const users = await getAllUsers()
  return users.find((u) => u.userId === userId) || null
}

export async function appendUser(user: Omit<User, "rowIndex">): Promise<User> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  const newUser: User = { ...user, email: user.email.toLowerCase() }
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Users!A:K",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          newUser.userId,
          newUser.fullName,
          newUser.username,
          newUser.phoneNumber,
          newUser.email,
          newUser.passwordHash,
          newUser.provider,
          newUser.profileImage || "",
          newUser.emailVerified || "",
          newUser.createdAt,
          newUser.updatedAt,
        ],
      ],
    },
  })

  return newUser
}

export async function updateUser(userId: string, updates: Partial<User>): Promise<boolean> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  const now = new Date().toISOString()
  await ensureAllSheetsInitialized()
  const users = await getAllUsers()
  const target = users.find((u) => u.userId === userId)
  if (!target || !target.rowIndex) {
    return false
  }

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const merged: User = { ...target, ...updates, updatedAt: now }

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Users!A${target.rowIndex}:K${target.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          merged.userId,
          merged.fullName,
          merged.username,
          merged.phoneNumber,
          merged.email.toLowerCase(),
          merged.passwordHash,
          merged.provider,
          merged.profileImage || "",
          merged.emailVerified || "",
          merged.createdAt,
          merged.updatedAt,
        ],
      ],
    },
  })

  return true
}

// Backward compatibility function aliases for Customer naming
export const getAllCustomers = getAllUsers
export const getCustomerByEmail = getUserByEmail
export const getCustomerByUsername = getUserByUsername
export const getCustomerById = getUserById
export const appendCustomer = appendUser
export const updateCustomer = updateUser

// ── Product Managers (Google Sheets) ──────────────────────────────────────────
function sanitizeSheetText(value: string): string {
  const cleaned = String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim()
  return /^[=+\-@]/.test(cleaned) ? `'${cleaned}` : cleaned
}

async function fetchAllProductManagersRaw(): Promise<ProductManager[]> {
  if (!isSheetsConfigured()) {
    return []
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "ProductManagers!A2:I",
  })

  const rows = res.data.values ?? []
  return rows
    .map((r, i) => ({
      rowIndex: i + 2,
      managerId: String(r[0] ?? "").trim(),
      email: String(r[1] ?? "").trim().toLowerCase(),
      passwordHash: String(r[2] ?? "").trim(),
      role: String(r[3] ?? "product_manager").trim() || "product_manager",
      isActive: String(r[4] ?? "true").trim().toLowerCase() === "true",
      tokenVersion: Math.max(1, parseInt(String(r[5] ?? "1"), 10) || 1),
      lastLoginAt: String(r[6] ?? "").trim(),
      createdAt: String(r[7] ?? "").trim(),
      updatedAt: String(r[8] ?? "").trim(),
    }))
    .filter((m) => m.managerId !== "" && m.email !== "")
}

export const getAllProductManagers = withTTL(fetchAllProductManagersRaw, 60_000)

export async function getProductManagerByEmail(email: string): Promise<ProductManager | null> {
  const cleanEmail = email.trim().toLowerCase()
  if (!cleanEmail) return null
  const managers = await getAllProductManagers()
  return managers.find((m) => m.email === cleanEmail) || null
}

export async function updateProductManager(
  managerId: string,
  updates: Partial<Pick<ProductManager, "passwordHash" | "role" | "isActive" | "tokenVersion" | "lastLoginAt">>
): Promise<boolean> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  const now = new Date().toISOString()
  await ensureAllSheetsInitialized()
  const managers = await fetchAllProductManagersRaw()
  const target = managers.find((m) => m.managerId === managerId)
  if (!target || !target.rowIndex) {
    return false
  }

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const merged: ProductManager = { ...target, ...updates, updatedAt: now }

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `ProductManagers!A${target.rowIndex}:I${target.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          sanitizeSheetText(merged.managerId),
          sanitizeSheetText(merged.email.toLowerCase()),
          merged.passwordHash.trim(),
          sanitizeSheetText(merged.role || "product_manager"),
          merged.isActive ? "true" : "false",
          String(merged.tokenVersion),
          sanitizeSheetText(merged.lastLoginAt),
          sanitizeSheetText(merged.createdAt),
          merged.updatedAt,
        ],
      ],
    },
  })

  getAllProductManagers.invalidate()
  return true
}

export async function upsertProductManager(
  manager: Omit<ProductManager, "rowIndex">
): Promise<ProductManager> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  await ensureAllSheetsInitialized()
  const cleanEmail = manager.email.trim().toLowerCase()
  const existingList = await fetchAllProductManagersRaw()
  const existing = existingList.find((m) => m.email === cleanEmail)

  if (existing && existing.rowIndex) {
    await updateProductManager(existing.managerId, {
      passwordHash: manager.passwordHash,
      role: manager.role,
      isActive: manager.isActive,
      tokenVersion: manager.tokenVersion,
      lastLoginAt: manager.lastLoginAt,
    })
    return { ...existing, ...manager, email: cleanEmail }
  }

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "ProductManagers!A:I",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          sanitizeSheetText(manager.managerId),
          sanitizeSheetText(cleanEmail),
          manager.passwordHash.trim(),
          sanitizeSheetText(manager.role || "product_manager"),
          manager.isActive ? "true" : "false",
          String(manager.tokenVersion),
          sanitizeSheetText(manager.lastLoginAt),
          sanitizeSheetText(manager.createdAt),
          manager.updatedAt,
        ],
      ],
    },
  })

  getAllProductManagers.invalidate()
  return { ...manager, email: cleanEmail }
}

// ── User Activity Logging ─────────────────────────────────────────────────────
// Recent activity cache for in-memory deduplication (5-second window)
const recentActivityHashes = new Map<string, number>()

export async function logUserActivity(
  userId: string,
  activityType: string,
  description: string,
  idempotencyKey?: string
): Promise<UserActivityRecord> {
  // Idempotency / deduplication check
  const nowMs = Date.now()
  const dedupKey = idempotencyKey
    ? `idem:${userId}:${idempotencyKey}`
    : `${userId}:${activityType}:${description}`
  const dedupWindowMs = idempotencyKey ? 60_000 : 2000
  const lastLogged = recentActivityHashes.get(dedupKey)
  if (lastLogged && nowMs - lastLogged < dedupWindowMs) {
    // Return early if identical event logged within dedup window
    return {
      activityId: `act_dedup_${nowMs}`,
      userId,
      activityType,
      description,
      createdAt: new Date(lastLogged).toISOString(),
    }
  }
  recentActivityHashes.set(dedupKey, nowMs)
  // Prune dedup cache periodically
  if (recentActivityHashes.size > 200) {
    for (const [key, timestamp] of recentActivityHashes.entries()) {
      if (nowMs - timestamp > 10_000) {
        recentActivityHashes.delete(key)
      }
    }
  }

  const activityId = `act_${nowMs}_${Math.random().toString(36).substring(2, 7)}`
  const createdAt = new Date().toISOString()
  const record: UserActivityRecord = {
    activityId,
    userId,
    activityType,
    description,
    createdAt,
  }

  if (isSheetsConfigured()) {
    try {
      await ensureAllSheetsInitialized()
      const auth = getAuth()
      const sheets = google.sheets({ version: "v4", auth })
      const spreadsheetId = getSheetId()

      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: "User Activity!A:E",
        valueInputOption: "RAW",
        requestBody: {
          values: [[activityId, userId, activityType, description, createdAt]],
        },
      })
      if (
        activityType === "CART_ADD" ||
        activityType === "CART_REMOVE" ||
        activityType === "WISHLIST_ADD" ||
        activityType === "WISHLIST_REMOVE"
      ) {
        getTodayUserActivityEvents.invalidate()
      }
    } catch (err) {
      console.error("Error logging user activity to sheet:", err)
    }
  }

  return record
}

export async function getUserActivities(userId: string): Promise<UserActivityRecord[]> {
  if (!isSheetsConfigured()) {
    return []
  }

  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "User Activity!A2:E",
    })

    const rows = res.data.values ?? []
    return rows
      .map((r, i) => ({
        rowIndex: i + 2,
        activityId: r[0] ?? "",
        userId: r[1] ?? "",
        activityType: r[2] ?? "",
        description: r[3] ?? "",
        createdAt: r[4] ?? "",
      }))
      .filter((a) => a.userId === userId)
  } catch (err) {
    console.error("Error fetching user activities:", err)
    return []
  }
}

// ── Password Reset Management ─────────────────────────────────────────────────
export async function appendPasswordReset(
  record: Omit<PasswordResetRecord, "rowIndex">
): Promise<PasswordResetRecord> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Password Reset!A:G",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          record.resetId,
          record.userId,
          record.email.toLowerCase(),
          record.tokenHash,
          record.expiresAt,
          record.used,
          record.createdAt,
        ],
      ],
    },
  })

  return record
}

export async function getPasswordResetByTokenHash(
  tokenHash: string,
  email?: string
): Promise<PasswordResetRecord | null> {
  if (!isSheetsConfigured()) {
    return null
  }

  const cleanEmail = email ? email.trim().toLowerCase() : undefined
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Password Reset!A2:G",
  })

  const rows = res.data.values ?? []
  const sheetRecords: PasswordResetRecord[] = rows.map((r, i) => ({
    rowIndex: i + 2,
    resetId: r[0] ?? "",
    userId: r[1] ?? "",
    email: (r[2] ?? "").toLowerCase(),
    tokenHash: r[3] ?? "",
    expiresAt: r[4] ?? "",
    used: r[5] ?? "false",
    createdAt: r[6] ?? "",
  }))

  return (
    sheetRecords.find(
      (r) => r.tokenHash === tokenHash && (!cleanEmail || r.email.toLowerCase() === cleanEmail) && r.used !== "true"
    ) || null
  )
}

export async function markPasswordResetAsUsed(resetId: string): Promise<boolean> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Password Reset!A2:G",
  })

  const rows = res.data.values ?? []
  const rowIndex = rows.findIndex((r) => r[0] === resetId)
  if (rowIndex !== -1) {
    const targetRow = rowIndex + 2
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Password Reset!F${targetRow}`,
      valueInputOption: "RAW",
      requestBody: { values: [["true"]] },
    })
    return true
  }

  return false
}

// ── Orders Management (Sheet 2: Orders) ───────────────────────────────────────

export function invalidateOrdersCache() {
  getAllOrders.invalidate()
  getOrdersByEmail.invalidate()
  getOrdersByUserId.invalidate()
  getOrderByPaymentId.invalidate()
}

// ── Order Tracking & Lifecycle Constants ──────────────────────────────────────
export const ORDER_LIFECYCLE_SEQUENCE = [
  "Accepted",
  "Packing",
  "Ready to Ship",
  "Shipping",
  "Collected by Customer",
] as const

export const ALLOWED_STATUS_TRANSITIONS: Record<string, string[]> = {
  Pending: ["Accepted", "Rejected", "Cancelled"],
  Processing: ["Accepted", "Packing", "Ready to Ship", "Shipping", "Collected by Customer", "Rejected", "Cancelled"],
  Accepted: ["Packing", "Ready to Ship", "Shipping", "Collected by Customer", "Rejected", "Cancelled"],
  Packing: ["Ready to Ship", "Shipping", "Collected by Customer", "Cancelled"],
  "Ready to Ship": ["Shipping", "Collected by Customer", "Cancelled"],
  Shipping: ["Collected by Customer"],
  Shipped: ["Collected by Customer"],
  "Collected by Customer": [],
  Delivered: [],
  Rejected: [],
  Cancelled: [],
}

export const NEXT_STATUS_MAP: Record<string, string> = {
  Pending: "Accepted",
  Processing: "Accepted",
  Accepted: "Packing",
  Packing: "Ready to Ship",
  "Ready to Ship": "Shipping",
  Shipping: "Collected by Customer",
  Shipped: "Collected by Customer",
}

export const NEXT_ACTION_LABELS: Record<string, string> = {
  Pending: "Accept Order",
  Processing: "Accept Order",
  Accepted: "Start Packing",
  Packing: "Ready to Ship",
  "Ready to Ship": "Ship Order",
  Shipping: "Mark as Collected",
  Shipped: "Mark as Collected",
}

// ── Order Status History Management ───────────────────────────────────────────
export async function getOrderStatusHistory(orderId?: string): Promise<OrderStatusHistoryItem[]> {
  if (!isSheetsConfigured()) {
    return []
  }

  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "OrderStatusHistory!A2:G",
    })

    const rows = res.data.values ?? []
    const list: OrderStatusHistoryItem[] = rows
      .filter((r) => r[0])
      .map((r, i) => ({
        rowIndex: i + 2,
        historyId: r[0] ?? "",
        orderId: r[1] ?? "",
        previousStatus: r[2] ?? "",
        newStatus: r[3] ?? "",
        changedAt: r[4] ?? "",
        changedBy: r[5] ?? "",
        remarks: r[6] ?? "",
      }))

    return orderId ? list.filter((h) => h.orderId === orderId) : list
  } catch (err) {
    console.error("Error reading OrderStatusHistory sheet:", err)
    return []
  }
}

export async function appendOrderStatusHistory(
  item: Omit<OrderStatusHistoryItem, "rowIndex">
): Promise<OrderStatusHistoryItem> {
  const historyItem: OrderStatusHistoryItem = { ...item }
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "OrderStatusHistory!A:G",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          historyItem.historyId,
          historyItem.orderId,
          historyItem.previousStatus,
          historyItem.newStatus,
          historyItem.changedAt,
          historyItem.changedBy,
          historyItem.remarks || "",
        ],
      ],
    },
  })

  return historyItem
}

// ── Unified Order Status Transition ───────────────────────────────────────────
export async function transitionOrderStatus(params: {
  orderId: string
  newStatus: string
  changedBy: string
  remarks?: string
  rejectionReason?: string
}): Promise<{ success: boolean; error?: string; order?: Order }> {
  const { orderId, newStatus, changedBy, remarks, rejectionReason } = params
  const now = new Date().toISOString()

  invalidateOrdersCache()
  const orders = await getAllOrders()
  const match = orders.find((o) => o.orderId === orderId)
  if (!match) {
    return { success: false, error: "Order not found" }
  }

  const currentStatus = match.orderStatus || "Pending"

  // Prevent duplicate updates
  if (currentStatus === newStatus) {
    return { success: false, error: `Order is already in "${newStatus}" status.` }
  }

  // Validate allowed transition
  const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus] || []
  if (!allowed.includes(newStatus)) {
    return {
      success: false,
      error: `Invalid status transition: cannot move order from "${currentStatus}" to "${newStatus}".`,
    }
  }

  // Map specific stage timestamps
  const timestampUpdates: Partial<Order> = {
    updatedAt: now,
    lastStatusUpdatedAt: now,
    lastStatusUpdatedBy: changedBy,
    orderStatus: newStatus,
    status: newStatus,
  }

  if (newStatus === "Accepted") timestampUpdates.acceptedAt = now
  else if (newStatus === "Rejected") {
    timestampUpdates.rejectedAt = now
    timestampUpdates.rejectionReason = rejectionReason || remarks || ""
  } else if (newStatus === "Cancelled") {
    timestampUpdates.cancellationStatus = "Cancelled"
    timestampUpdates.cancellationReason = rejectionReason || remarks || "Cancelled by customer"
    timestampUpdates.cancellationDate = now
  } else if (newStatus === "Packing") timestampUpdates.packingAt = now
  else if (newStatus === "Ready to Ship") timestampUpdates.readyToShipAt = now
  else if (newStatus === "Shipping") timestampUpdates.shippingAt = now
  else if (newStatus === "Collected by Customer") timestampUpdates.collectedAt = now

  if (!isSheetsConfigured() || !match.rowIndex) {
    return { success: false, error: "Google Sheets database is not configured or order row is missing." }
  }

  const updatedOrderRecord: Order = { ...match, ...timestampUpdates }

  // Google Sheets database update
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const batchData: Array<{ range: string; values: string[][] }> = [
      { range: `Orders!O${match.rowIndex}`, values: [[newStatus]] },
      { range: `Orders!R${match.rowIndex}`, values: [[now]] },
      { range: `Orders!Z${match.rowIndex}:AA${match.rowIndex}`, values: [[now, changedBy]] },
    ]

    if (newStatus === "Accepted") {
      batchData.push({ range: `Orders!S${match.rowIndex}`, values: [[now]] })
    } else if (newStatus === "Rejected") {
      batchData.push({ range: `Orders!T${match.rowIndex}:U${match.rowIndex}`, values: [[now, rejectionReason || ""]] })
    } else if (newStatus === "Cancelled") {
      batchData.push({
        range: `Orders!AT${match.rowIndex}:AV${match.rowIndex}`,
        values: [["Cancelled", rejectionReason || remarks || "Cancelled by customer", now]],
      })
    } else if (newStatus === "Packing") {
      batchData.push({ range: `Orders!V${match.rowIndex}`, values: [[now]] })
    } else if (newStatus === "Ready to Ship") {
      batchData.push({ range: `Orders!W${match.rowIndex}`, values: [[now]] })
    } else if (newStatus === "Shipping") {
      batchData.push({ range: `Orders!X${match.rowIndex}`, values: [[now]] })
    } else if (newStatus === "Collected by Customer") {
      batchData.push({ range: `Orders!Y${match.rowIndex}`, values: [[now]] })
    }

    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data: batchData,
      },
    })
  } catch (err: any) {
    console.error("Failed to update order status in Google Sheets:", err)
    return { success: false, error: err.message || "Failed to update order in database" }
  }

  // Create immutable OrderStatusHistory record
  await appendOrderStatusHistory({
    historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    orderId,
    previousStatus: currentStatus,
    newStatus,
    changedAt: now,
    changedBy,
    remarks: remarks || (newStatus === "Rejected" ? rejectionReason : `Order moved to ${newStatus}`),
  })

  // Log important business activity for customer
  if (updatedOrderRecord?.userId) {
    let actType = "ORDER_STATUS_CHANGED"
    if (newStatus === "Delivered") actType = "ORDER_DELIVERED"
    else if (newStatus === "Cancelled" || newStatus === "Rejected") actType = "ORDER_CANCELLED"
    await logUserActivity(
      updatedOrderRecord.userId,
      actType,
      `Order ${updatedOrderRecord.orderNumber || orderId} status updated to ${newStatus}`
    ).catch(() => {})
  }

  invalidateOrdersCache()
  return { success: true, order: updatedOrderRecord }
}

export async function acceptOrder(orderId: string, changedBy = "manager"): Promise<{ success: boolean; error?: string }> {
  return transitionOrderStatus({
    orderId,
    newStatus: "Accepted",
    changedBy,
  })
}

export async function rejectOrder(
  orderId: string,
  rejectionReason = "",
  changedBy = "manager"
): Promise<{ success: boolean; error?: string }> {
  return transitionOrderStatus({
    orderId,
    newStatus: "Rejected",
    changedBy,
    rejectionReason,
  })
}

export async function cancelOrderByCustomer(
  orderId: string,
  cancellationReason = "",
  changedBy = "customer"
): Promise<{ success: boolean; error?: string; order?: Order }> {
  const res = await transitionOrderStatus({
    orderId,
    newStatus: "Cancelled",
    changedBy,
    rejectionReason: cancellationReason,
    remarks: cancellationReason ? `Cancelled by customer: ${cancellationReason}` : "Cancelled by customer",
  })
  if (res.success) {
    await saveOrderRefundDetails({ orderId, cancelledBy: "Customer" }).catch(() => {})
  }
  return res
}

let orderRefundLockChain: Promise<void> = Promise.resolve()
export async function withOrderRefundLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = orderRefundLockChain
  orderRefundLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

export async function saveOrderRefundDetails(params: {
  orderId: string
  refundStatus?: string
  refundMethod?: string
  refundAmount?: number
  refundTransactionId?: string
  refundDate?: string
  refundedBy?: string
  refundError?: string
  cancelledBy?: string
  refundId?: string
  refundUpiId?: string
  refundInitiatedAt?: string
  refundEmailStatus?: string
}): Promise<{ success: boolean; order?: Order; error?: string }> {
  if (!isSheetsConfigured()) {
    return { success: false, error: "Google Sheets database is not configured." }
  }
  invalidateOrdersCache()
  const orders = await getAllOrders()
  const match = orders.find((o) => o.orderId === params.orderId)
  if (!match || !match.rowIndex) {
    return { success: false, error: "Order not found" }
  }

  const nextValues: Order = {
    ...match,
    ...(params.refundStatus !== undefined ? { refundStatus: params.refundStatus } : {}),
    ...(params.refundMethod !== undefined ? { refundMethod: params.refundMethod } : {}),
    ...(params.refundAmount !== undefined ? { refundAmount: params.refundAmount } : {}),
    ...(params.refundTransactionId !== undefined ? { refundTransactionId: params.refundTransactionId } : {}),
    ...(params.refundDate !== undefined ? { refundDate: params.refundDate } : {}),
    ...(params.refundedBy !== undefined ? { refundedBy: params.refundedBy } : {}),
    ...(params.refundError !== undefined ? { refundError: params.refundError } : {}),
    ...(params.cancelledBy !== undefined ? { cancelledBy: params.cancelledBy } : {}),
    ...(params.refundId !== undefined ? { refundId: params.refundId } : {}),
    ...(params.refundUpiId !== undefined ? { refundUpiId: params.refundUpiId } : {}),
    ...(params.refundInitiatedAt !== undefined ? { refundInitiatedAt: params.refundInitiatedAt } : {}),
    ...(params.refundEmailStatus !== undefined ? { refundEmailStatus: params.refundEmailStatus } : {}),
  }

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Orders!BE${match.rowIndex}:BP${match.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [[
        nextValues.refundStatus ?? "",
        nextValues.refundMethod ?? "",
        nextValues.refundAmount != null ? nextValues.refundAmount : "",
        nextValues.refundTransactionId ?? "",
        nextValues.refundDate ?? "",
        nextValues.refundedBy ?? "",
        nextValues.refundError ?? "",
        nextValues.cancelledBy ?? "",
        nextValues.refundId ?? "",
        nextValues.refundUpiId ?? "",
        nextValues.refundInitiatedAt ?? "",
        nextValues.refundEmailStatus ?? "",
      ]],
    },
  })
  invalidateOrdersCache()
  return { success: true, order: nextValues }
}

export async function generateNextOrderId(): Promise<string> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const sequenceBaseResult = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "OrderSequence!A2:B",
  })
  const sequenceRows = sequenceBaseResult.data.values ?? []
  const ordersResult = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Orders!A2:A",
  })
  const maxExistingSequence = (ordersResult.data.values ?? []).reduce((max, row) => {
    const match = String(row[0] || "").trim().match(/^ORD-(\d{1,7})$/)
    const value = match ? Number(match[1]) : 0
    return Number.isSafeInteger(value) ? Math.max(max, value) : max
  }, 0)

  let missingLegacyRows = Math.max(0, maxExistingSequence - sequenceRows.length)
  while (missingLegacyRows > 0) {
    const batchSize = Math.min(missingLegacyRows, 1000)
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "OrderSequence!A:B",
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: Array.from({ length: batchSize }, (_, index) => [
          `LEGACY-${sequenceRows.length + index + 1}`,
          "LEGACY",
        ]),
      },
    })
    missingLegacyRows -= batchSize
  }

  const allocation = await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "OrderSequence!A:B",
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: {
      values: [["ALLOCATING", new Date().toISOString()]],
    },
  })
  const appendedRow = Number(allocation.data.updates?.updatedRange?.match(/![A-Z]+(\d+)/i)?.[1])
  if (!Number.isSafeInteger(appendedRow) || appendedRow < 3) {
    throw new Error("Google Sheets did not return the allocated order sequence row.")
  }

  const nextSequence = appendedRow - 1
  const orderId = `ORD-${String(nextSequence).padStart(5, "0")}`
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `OrderSequence!A${appendedRow}`,
    valueInputOption: "RAW",
    requestBody: { values: [[orderId]] },
  })

  return orderId
}

export async function appendOrder(orderData: {
  orderId?: string
  customerName: string
  email: string
  userId?: string
  orderNumber?: string
  phoneNumber?: string
  shippingAddress?: string
  items?: string
  product?: string
  subtotal?: number
  shippingCharge?: number
  discount?: number
  totalAmount?: number
  amount?: number
  paymentMethod?: string
  paymentStatus?: string
  orderStatus?: string
  transactionId?: string
  paymentId?: string
  deliveryPincode?: string
  shippingProvider?: string
  shipmentActualWeight?: number
  shipmentChargeableWeight?: number
  shipmentDimensions?: string
  shippingCalculationDate?: string
  // Delhivery One shipment booking & tracking fields
  shipmentId?: string
  awbNumber?: string
  courierName?: string
  shipmentStatus?: string
  bookingStatus?: string
  bookingDate?: string
  pickupDate?: string
  deliveryDate?: string
  lastTrackingEvent?: string
  lastTrackingUpdate?: string
  trackingUrl?: string
  bookingError?: string
  cancellationStatus?: string
  cancellationReason?: string
  cancellationDate?: string
  // GST Tax Invoice fields
  invoiceNumber?: string
  invoiceDate?: string
  billingAddress?: string
  invoiceSnapshot?: string
  customerGstin?: string
  // Optional coupon fields (if saved on order)
  couponCode?: string
  couponDiscountPercent?: number
  couponDiscountAmount?: number
  // Admin cancellation & refund tracking fields
  refundStatus?: string
  refundMethod?: string
  refundAmount?: number
  refundTransactionId?: string
  refundDate?: string
  refundedBy?: string
  refundError?: string
  cancelledBy?: string
  refundId?: string
  refundUpiId?: string
  refundInitiatedAt?: string
  refundEmailStatus?: string
}): Promise<string> {
  const orderId = orderData.orderId || (await generateNextOrderId())
  const orderSequence = orderId.match(/^ORD-(\d{1,7})$/)?.[1]
  const orderNumber = orderData.orderNumber || (orderSequence
    ? `CLS-${orderSequence.padStart(5, "0")}`
    : `CLS-${Date.now().toString().slice(-6)}`)
  const cleanEmail = orderData.email.trim().toLowerCase()

  // Try to associate with an existing user if userId wasn't provided
  let resolvedUserId = orderData.userId || ""
  if (!resolvedUserId) {
    try {
      const user = await getUserByEmail(cleanEmail)
      if (user) {
        resolvedUserId = user.userId
      }
    } catch {
      // ignore
    }
  }

  const items = orderData.items || orderData.product || "CLASPO Electronics Order"
  const totalAmount = orderData.totalAmount ?? orderData.amount ?? 0
  const subtotal = orderData.subtotal ?? totalAmount
  const shippingCharge = orderData.shippingCharge ?? 0
  const discount = orderData.discount ?? 0
  const paymentMethod = orderData.paymentMethod || "Razorpay"
  const paymentStatus = orderData.paymentStatus || "Paid"
  const orderStatus =
    orderData.orderStatus || (paymentStatus === "Paid" ? "Accepted" : "Processing")
  const transactionId = orderData.transactionId || orderData.paymentId || ""
  const now = new Date().toISOString()
  const acceptedAt = orderStatus === "Accepted" ? now : ""

  let resolvedInvoiceNumber = (orderData.invoiceNumber || "").trim()
  const resolvedInvoiceDate = orderData.invoiceDate || now
  const resolvedBillingAddress = orderData.billingAddress || orderData.shippingAddress || ""
  let resolvedInvoiceSnapshot = orderData.invoiceSnapshot || ""

  if (!resolvedInvoiceNumber || !resolvedInvoiceSnapshot) {
    try {
      const { generateUniqueInvoiceNumber, buildGstInvoiceFromOrder } = await import("./gst-invoice")
      if (!resolvedInvoiceNumber) {
        const existingOrders = await getAllOrders().catch(() => [])
        resolvedInvoiceNumber = generateUniqueInvoiceNumber(existingOrders, resolvedInvoiceDate)
      }
      if (!resolvedInvoiceSnapshot) {
        const catalogProducts = await getProducts(true).catch(() => [])
        const snapshot = buildGstInvoiceFromOrder(
          {
            orderId,
            userId: resolvedUserId,
            orderNumber,
            customerName: orderData.customerName,
            email: cleanEmail,
            phoneNumber: orderData.phoneNumber || "",
            shippingAddress: orderData.shippingAddress || "",
            billingAddress: resolvedBillingAddress,
            items,
            product: items,
            subtotal,
            shippingCharge,
            discount,
            totalAmount,
            amount: totalAmount,
            paymentMethod,
            paymentStatus,
            orderStatus,
            status: orderStatus,
            transactionId,
            createdAt: now,
            updatedAt: now,
            deliveryPincode: orderData.deliveryPincode || "",
            customerGstin: orderData.customerGstin || "",
            couponCode: orderData.couponCode,
            couponDiscountPercent: orderData.couponDiscountPercent,
          },
          catalogProducts,
          resolvedInvoiceNumber,
          resolvedInvoiceDate
        )
        resolvedInvoiceSnapshot = JSON.stringify(snapshot)
      }
    } catch {
      if (!resolvedInvoiceNumber) {
        resolvedInvoiceNumber = `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`
      }
    }
  }

  const orderRecord: Order = {
    orderId,
    userId: resolvedUserId,
    orderNumber,
    customerName: orderData.customerName,
    email: cleanEmail,
    phoneNumber: orderData.phoneNumber || "",
    shippingAddress: orderData.shippingAddress || "",
    items,
    product: items,
    subtotal,
    shippingCharge,
    discount,
    totalAmount,
    amount: totalAmount,
    paymentMethod,
    paymentStatus,
    orderStatus,
    status: orderStatus,
    transactionId,
    comments: transactionId ? `Payment ID: ${transactionId}` : "",
    createdAt: now,
    updatedAt: now,
    deliveryPincode: orderData.deliveryPincode || "",
    shippingProvider: orderData.shippingProvider || "Delhivery",
    shipmentActualWeight: orderData.shipmentActualWeight,
    shipmentChargeableWeight: orderData.shipmentChargeableWeight,
    shipmentDimensions: orderData.shipmentDimensions || "",
    shippingCalculationDate: orderData.shippingCalculationDate || (orderData.deliveryPincode ? now : ""),
  }

  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Orders!A:BD",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          orderRecord.orderId,
          orderRecord.userId,
          orderRecord.orderNumber,
          orderRecord.customerName,
          orderRecord.email,
          orderRecord.phoneNumber,
          orderRecord.shippingAddress,
          orderRecord.items,
          orderRecord.subtotal,
          orderRecord.shippingCharge,
          orderRecord.discount,
          orderRecord.totalAmount,
          orderRecord.paymentMethod,
          orderRecord.paymentStatus,
          orderRecord.orderStatus,
          orderRecord.transactionId,
          orderRecord.createdAt,
          orderRecord.updatedAt,
          acceptedAt, // acceptedAt
          "", // rejectedAt
          "", // rejectionReason
          "", // packingAt
          "", // readyToShipAt
          "", // shippingAt
          "", // collectedAt
          now, // lastStatusUpdatedAt
          orderStatus === "Accepted" ? "System (Payment Verified)" : "Customer", // lastStatusUpdatedBy
          orderRecord.deliveryPincode || "",
          orderRecord.shippingProvider || "Delhivery",
          orderRecord.shipmentActualWeight != null ? orderRecord.shipmentActualWeight : "",
          orderRecord.shipmentChargeableWeight != null ? orderRecord.shipmentChargeableWeight : "",
          orderRecord.shipmentDimensions || "",
          orderRecord.shippingCalculationDate || "",
          "", // shipmentId
          "", // awbNumber
          "", // courierName
          "", // shipmentStatus
          "", // bookingStatus
          "", // bookingDate
          "", // pickupDate
          "", // deliveryDate
          "", // lastTrackingEvent
          "", // lastTrackingUpdate
          "", // trackingUrl
          "", // bookingError
          "", // cancellationStatus
          "", // cancellationReason
          "", // cancellationDate
          resolvedInvoiceNumber,
          resolvedInvoiceDate,
          resolvedBillingAddress,
          resolvedInvoiceSnapshot,
          orderData.customerGstin || "",
          orderData.couponCode || "",
          orderData.couponDiscountPercent != null ? orderData.couponDiscountPercent : "",
          orderData.couponDiscountAmount != null ? orderData.couponDiscountAmount : "",
          "", // refundStatus
          "", // refundMethod
          "", // refundAmount
          "", // refundTransactionId
          "", // refundDate
          "", // refundedBy
          "", // refundError
          "", // cancelledBy
          "", // refundId
          "", // refundUpiId
          "", // refundInitiatedAt
          "", // refundEmailStatus
        ],
      ],
    },
  })
  invalidateOrdersCache()

  await appendOrderStatusHistory({
    historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    orderId: orderRecord.orderId,
    previousStatus: "None",
    newStatus: orderStatus,
    changedAt: now,
    changedBy: orderStatus === "Accepted" ? "System (Payment Verified)" : (orderRecord.customerName || "Customer"),
    remarks: orderStatus === "Accepted"
      ? "Order placed and automatically accepted upon verified payment"
      : "Customer placed order",
  }).catch(() => {})

  if (resolvedUserId) {
    await logUserActivity(
      resolvedUserId,
      "ORDER_PLACED",
      `Order ${orderNumber} placed for ${orderRecord.items}`
    ).catch(() => {})
  }

  await createPmNotification({
    idempotencyKey: `NTF-ORD-${orderId}`,
    type: "ORDER_PLACED",
    title: "New Order Received",
    message: `Order ${orderId} placed by ${orderRecord.customerName || cleanEmail} for ₹${Number(totalAmount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
    orderId,
    customerName: orderRecord.customerName || cleanEmail,
    createdAt: now,
  }).catch(() => {})

  return orderId
}

function mapOrderRow(r: any[], rowIndex: number): Order {
  const orderId = r[0] ?? ""
  const transactionId = r[15] ?? ""
  const paymentStatus = (r[13] ?? "").trim()
  const orderStatus = (r[14] ?? "").trim() || (paymentStatus === "Paid" ? "Accepted" : "Processing")
  const totalAmount = Number(r[11]) || 0
  return {
    rowIndex,
    orderId,
    userId: r[1] ?? "",
    orderNumber: r[2] ?? "",
    customerName: r[3] ?? "",
    email: r[4] ?? "",
    phoneNumber: r[5] ?? "",
    shippingAddress: r[6] ?? "",
    items: r[7] ?? "",
    product: r[7] ?? "",
    subtotal: Number(r[8]) || 0,
    shippingCharge: Number(r[9]) || 0,
    discount: Number(r[10]) || 0,
    totalAmount,
    amount: totalAmount,
    paymentMethod: r[12] ?? "",
    paymentStatus: r[13] ?? "",
    orderStatus,
    status: orderStatus,
    transactionId,
    comments: transactionId ? `Payment ID: ${transactionId}` : "",
    createdAt: r[16] ?? "",
    updatedAt: r[17] ?? "",
    acceptedAt: r[18] ?? "",
    rejectedAt: r[19] ?? "",
    rejectionReason: r[20] ?? "",
    packingAt: r[21] ?? "",
    readyToShipAt: r[22] ?? "",
    shippingAt: r[23] ?? "",
    collectedAt: r[24] ?? "",
    lastStatusUpdatedAt: r[25] ?? (r[17] ?? ""),
    lastStatusUpdatedBy: r[26] ?? "",
    deliveryPincode: r[27] ?? "",
    shippingProvider: r[28] ?? "",
    shipmentActualWeight: r[29] !== undefined && r[29] !== "" ? Number(r[29]) : undefined,
    shipmentChargeableWeight: r[30] !== undefined && r[30] !== "" ? Number(r[30]) : undefined,
    shipmentDimensions: r[31] ?? "",
    shippingCalculationDate: r[32] ?? "",
    shipmentId: r[33] ?? "",
    awbNumber: r[34] ?? "",
    courierName: r[35] ?? "",
    shipmentStatus: r[36] ?? "",
    bookingStatus: r[37] ?? "",
    bookingDate: r[38] ?? "",
    pickupDate: r[39] ?? "",
    deliveryDate: r[40] ?? "",
    lastTrackingEvent: r[41] ?? "",
    lastTrackingUpdate: r[42] ?? "",
    trackingUrl: r[43] ?? "",
    bookingError: r[44] ?? "",
    cancellationStatus: r[45] ?? "",
    cancellationReason: r[46] ?? "",
    cancellationDate: r[47] ?? "",
    invoiceNumber: r[48] ?? "",
    invoiceDate: r[49] ?? "",
    billingAddress: r[50] ?? "",
    invoiceSnapshot: r[51] ?? "",
    customerGstin: r[52] ?? "",
    couponCode: (r[53] ?? "").trim() || undefined,
    couponDiscountPercent: r[54] !== undefined && r[54] !== "" ? Number(r[54]) : undefined,
    couponDiscountAmount: r[55] !== undefined && r[55] !== "" ? Number(r[55]) : undefined,
    refundStatus: (r[56] ?? "").trim() || undefined,
    refundMethod: (r[57] ?? "").trim() || undefined,
    refundAmount: r[58] !== undefined && r[58] !== "" ? Number(r[58]) : undefined,
    refundTransactionId: (r[59] ?? "").trim() || undefined,
    refundDate: (r[60] ?? "").trim() || undefined,
    refundedBy: (r[61] ?? "").trim() || undefined,
    refundError: (r[62] ?? "").trim() || undefined,
    cancelledBy: (r[63] ?? "").trim() || undefined,
    refundId: (r[64] ?? "").trim() || undefined,
    refundUpiId: (r[65] ?? "").trim() || undefined,
    refundInitiatedAt: (r[66] ?? "").trim() || undefined,
    refundEmailStatus: (r[67] ?? "").trim() || undefined,
  }
}

export const getOrdersByEmail = withTTL(async (email: string): Promise<Order[]> => {
  const cleanEmail = email.trim().toLowerCase()
  if (!isSheetsConfigured()) {
    return []
  }

  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Orders!A2:BP",
    })

    const rows = res.data.values ?? []
    return rows
      .map((r, i) => mapOrderRow(r, i + 2))
      .filter((o) => o.email.toLowerCase() === cleanEmail)
  } catch (err) {
    console.error("Error reading Orders sheet:", err)
    return []
  }
})

export const getOrdersByUserId = withTTL(async (userId: string): Promise<Order[]> => {
  if (!isSheetsConfigured()) {
    return []
  }

  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Orders!A2:BP",
    })

    const rows = res.data.values ?? []
    return rows
      .map((r, i) => mapOrderRow(r, i + 2))
      .filter((o) => o.userId === userId)
  } catch (err) {
    console.error("Error fetching orders by userId:", err)
    return []
  }
})

export const getAllOrders = withTTL(async (): Promise<Order[]> => {
  if (!isSheetsConfigured()) {
    return []
  }

  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Orders!A2:BP",
    })

    const rows = res.data.values ?? []
    return rows
      .map((r, i) => mapOrderRow(r, i + 2))
      .filter((o) => Boolean(o.orderId))
  } catch (err) {
    console.error("Error reading all orders:", err)
    return []
  }
})

export const getOrderByPaymentId = withTTL(async (paymentId: string): Promise<Order | null> => {
  const orders = await getAllOrders()
  return (
    orders.find(
      (o) => o.transactionId === paymentId || (o.comments && o.comments.includes(paymentId))
    ) ?? null
  )
})

export async function ensureOrderInvoice(orderIdOrPaymentId: string): Promise<{
  order: Order
  invoice: import("./gst-invoice").GstInvoiceData
} | null> {
  const orders = await getAllOrders()
  const order =
    orders.find(
      (o) =>
        o.orderId === orderIdOrPaymentId ||
        o.transactionId === orderIdOrPaymentId ||
        (o.comments && o.comments.includes(orderIdOrPaymentId))
    ) ?? null

  if (!order) return null

  const { buildGstInvoiceFromOrder, generateUniqueInvoiceNumber } = await import("./gst-invoice")

  if (order.invoiceNumber && order.invoiceSnapshot) {
    return {
      order,
      invoice: buildGstInvoiceFromOrder(order),
    }
  }

  const catalogProducts = await getProducts(true).catch(() => [])
  const invoiceNumber = order.invoiceNumber || generateUniqueInvoiceNumber(orders, order.createdAt)
  const invoiceDate = order.invoiceDate || order.createdAt || new Date().toISOString()
  const billingAddress = order.billingAddress || order.shippingAddress || ""
  const invoice = buildGstInvoiceFromOrder(order, catalogProducts, invoiceNumber, invoiceDate)
  const snapshotJson = JSON.stringify(invoice)

  if (isSheetsConfigured() && order.rowIndex) {
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    await ensureAllSheetsInitialized()
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Orders!AW${order.rowIndex}:AZ${order.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[invoiceNumber, invoiceDate, billingAddress, snapshotJson]],
      },
    })
    invalidateOrdersCache()
  }

  return {
    order: {
      ...order,
      invoiceNumber,
      invoiceDate,
      billingAddress,
      invoiceSnapshot: snapshotJson,
    },
    invoice,
  }
}

export async function updateOrderStatus(
  rowIndex: number,
  status: string,
  comments: string
): Promise<void> {
  if (!isSheetsConfigured()) return
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toISOString()

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Orders!O${rowIndex}:R${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [[status, comments, "", now]],
    },
  })
  invalidateOrdersCache()
}

// ── Categories ────────────────────────────────────────────────────────────────
const CATEGORIES_CACHE_TTL_MS = 120_000
let categoriesCache: { data: Category[]; timestamp: number } | null = null
let categoriesInflight: Promise<Category[]> | null = null

export function invalidateCategoriesCache() {
  categoriesCache = null
}

export async function getCategories(): Promise<Category[]> {
  if (!isSheetsConfigured()) {
    return DEFAULT_CLASPO_CATEGORIES
  }

  if (categoriesCache && Date.now() - categoriesCache.timestamp < CATEGORIES_CACHE_TTL_MS) {
    return categoriesCache.data
  }

  if (categoriesInflight) {
    return categoriesInflight
  }

  categoriesInflight = (async () => {
    try {
      await ensureAllSheetsInitialized()
      const auth = getAuth()
      const sheets = google.sheets({ version: "v4", auth })
      const spreadsheetId = getSheetId()

      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: "Categories!A1:G",
      })

      const allRows = res.data.values ?? []
      if (allRows.length <= 1) {
        categoriesCache = { data: DEFAULT_CLASPO_CATEGORIES, timestamp: Date.now() }
        return DEFAULT_CLASPO_CATEGORIES
      }

      const dataRows = allRows.slice(1)
      const categories: Category[] = dataRows
        .map((r, i) => ({
          id: r[0] || `cat_${i + 1}`,
          name: r[1] || "",
          slug: r[2] || (r[1] ? r[1].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : `category-${i + 1}`),
          description: r[3] || "",
          imageUrl: r[4] || "",
          badge: r[5] || "",
          displayOrder: r[6] ? Number(r[6]) : i + 1,
        }))
        .filter((c) => Boolean(c.name && c.name.trim() !== ""))
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))

      if (categories.length === 0) {
        categoriesCache = { data: DEFAULT_CLASPO_CATEGORIES, timestamp: Date.now() }
        return DEFAULT_CLASPO_CATEGORIES
      }

      categoriesCache = { data: categories, timestamp: Date.now() }
      return categories
    } catch (err) {
      console.warn("Failed to fetch categories from Google Sheets:", err)
      return categoriesCache?.data ?? DEFAULT_CLASPO_CATEGORIES
    } finally {
      categoriesInflight = null
    }
  })()

  return categoriesInflight
}

// ── Products ──────────────────────────────────────────────────────────────────
const PRODUCTS_CACHE_TTL_MS = 120_000
let productsCache: { data: Product[]; timestamp: number } | null = null
let productsInflight: Promise<Product[]> | null = null

export function invalidateProductsCache() {
  productsCache = null
}

function parseSheetNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null
  const cleaned = String(val).replace(/[₹$,\s]/g, "").trim()
  if (!cleaned) return null
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : null
}

async function fetchAllProductsFromSheets(): Promise<Product[]> {
  if (!isSheetsConfigured()) {
    return []
  }

  if (productsCache && Date.now() - productsCache.timestamp < PRODUCTS_CACHE_TTL_MS) {
    return productsCache.data
  }

  if (productsInflight) {
    return productsInflight
  }

  productsInflight = (async () => {
    try {
      await ensureAllSheetsInitialized()
      const auth = getAuth()
      const sheets = google.sheets({ version: "v4", auth })
      const spreadsheetId = getSheetId()

      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: "Products!A1:AI",
      })

      const allRows = res.data.values ?? []
      if (allRows.length <= 1) {
        productsCache = { data: [], timestamp: Date.now() }
        return []
      }

      const headerRow = allRows[0] ?? []
      const isNewSchema = headerRow[0]?.toLowerCase().includes("productid")
      const dataRows = allRows.slice(1)

      const products: Product[] = dataRows
        .map((r, i) => {
          const rowIndex = i + 2
          if (isNewSchema) {
            const productId = r[0] || `prod_${rowIndex}`
            const productName = r[1] || ""
            const slug = r[2] || slugify(productName)
            const sku = r[3] || ""
            const category = r[4] || "General"
            const shortDescription = r[5] || ""
            const description = r[6] || ""
            const price = parseSheetNumber(r[7]) ?? 0
            const parsedDiscount = parseSheetNumber(r[8])
            const discountPrice =
              parsedDiscount !== null && parsedDiscount > 0 ? parsedDiscount : undefined
            const stock = Math.max(0, Math.floor(parseSheetNumber(r[9]) ?? 0))
            const primaryImage = r[10] || ""

            let additionalImages: ProductMediaItem[] = []
            try {
              if (r[11]) {
                const parsed = JSON.parse(r[11])
                if (Array.isArray(parsed)) additionalImages = parsed
              }
            } catch {}

            const primaryVideo = r[12] || ""
            let additionalVideos: ProductVideoItem[] = []
            try {
              if (r[13]) {
                const parsed = JSON.parse(r[13])
                if (Array.isArray(parsed)) additionalVideos = parsed
              }
            } catch {}

            const status: "Active" | "Inactive" = (r[14] || "Active") === "Inactive" ? "Inactive" : "Active"
            const createdAt = r[15] || new Date().toISOString()
            const updatedAt = r[16] || createdAt

            let reviews: ProductReviewItem[] = []
            try {
              if (r[17]) {
                const parsed = JSON.parse(r[17])
                if (Array.isArray(parsed)) {
                  reviews = parsed
                    .filter((rev): rev is ProductReviewItem => Boolean(rev && typeof rev === "object" && (!rev.productId || rev.productId === productId)))
                    .map((rev) => ({
                      ...rev,
                      productId: rev.productId || productId,
                      verified: rev.verified ?? Boolean(rev.orderId),
                    }))
                }
              }
            } catch {}

            let howToUse: ProductHowToStep[] = []
            try {
              if (r[18]) {
                const parsed = JSON.parse(r[18])
                if (Array.isArray(parsed)) howToUse = parsed
              }
            } catch {}

            let colors: ProductColorVariant[] = []
            try {
              if (r[19]) {
                const parsed = JSON.parse(r[19])
                if (Array.isArray(parsed)) {
                  colors = parsed
                    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object" && c.name))
                    .map((c, idx) => ({
                      id: typeof c.id === "string" && c.id ? c.id : `color_${idx}_${String(c.name).toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
                      name: String(c.name).trim(),
                      hex: typeof c.hex === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c.hex.trim()) ? c.hex.trim() : "#17191C",
                      available: c.available !== false,
                      activeStock: c.activeStock !== undefined && c.activeStock !== null && c.activeStock !== "" && Number.isFinite(Number(c.activeStock))
                        ? Math.max(0, Math.floor(Number(c.activeStock)))
                        : null,
                      stock: c.stock !== undefined && c.stock !== null && c.stock !== "" && Number.isFinite(Number(c.stock))
                        ? Math.max(0, Math.floor(Number(c.stock)))
                        : null,
                    }))
                }
              }
            } catch {}

            const reviewCount = reviews.length
            const averageRating =
              reviewCount > 0
                ? reviews.reduce((sum, rev) => sum + (Number(rev.rating) || 0), 0) / reviewCount
                : 0

            // Compose imageUrl for backward compatibility: primaryImage or first additional image
            const fallbackImage = additionalImages.length > 0 ? additionalImages[0].url : ""
            const resolvedImageUrl = primaryImage || fallbackImage || ""

            // Active Stock (column U, index 20): manager-set physical stock
            // Passive Stock (column J, index 9): automatically decremented by orders
            const rawActiveStock = parseSheetNumber(r[20])
            const activeStock = rawActiveStock !== null ? Math.max(0, Math.floor(rawActiveStock)) : undefined

            // Dimensions & Weight (columns V-Z, indices 21-25)
            const length = parseSheetNumber(r[21]) ?? undefined
            const width = parseSheetNumber(r[22]) ?? undefined
            const height = parseSheetNumber(r[23]) ?? undefined
            const actualWeight = parseSheetNumber(r[24]) ?? undefined
            const rawWeightUnit = (r[25] || "").trim().toLowerCase()
            const weightUnit = rawWeightUnit === "kg" ? "kg" : (actualWeight ? "g" : undefined)

            // Pack / Quantity Options (column AA, index 26)
            let packOptions: ProductPackOption[] = []
            try {
              if (r[26]) {
                const parsed = JSON.parse(r[26])
                if (Array.isArray(parsed)) {
                  packOptions = parsed
                    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object" && Number(p.quantity) > 0))
                    .map((p, idx) => {
                      const qty = Math.max(1, Math.floor(Number(p.quantity)))
                      const label = typeof p.label === "string" && p.label.trim() ? p.label.trim() : `Pack of ${qty}`
                      const packPrice = Number.isFinite(Number(p.price)) ? Math.max(0, Number(p.price)) : price
                      const rawDisc = p.discountPrice !== undefined && p.discountPrice !== null && p.discountPrice !== "" && Number.isFinite(Number(p.discountPrice))
                        ? Math.max(0, Number(p.discountPrice))
                        : null
                      const numOrNull = (v: unknown): number | null =>
                        v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v))
                          ? Math.max(0, Number(v))
                          : null
                      const packStatus: "Active" | "Inactive" =
                        p.status === "Inactive" || p.available === false ? "Inactive" : "Active"
                      return {
                        id: typeof p.id === "string" && p.id ? p.id : `pack_${qty}_${idx}`,
                        quantity: qty,
                        label,
                        status: packStatus,
                        price: packPrice,
                        discountPrice: rawDisc !== null && rawDisc > 0 ? rawDisc : null,
                        grossAmount: numOrNull(p.grossAmount),
                        discountAmount: numOrNull(p.discountAmount),
                        discountPercent: numOrNull(p.discountPercent),
                        taxableValue: numOrNull(p.taxableValue),
                        igstRate: numOrNull(p.igstRate),
                        igstAmount: numOrNull(p.igstAmount),
                        cgstAmount: numOrNull(p.cgstAmount),
                        cess: numOrNull(p.cess),
                        available: packStatus === "Active",
                        activeStock: p.activeStock !== undefined && p.activeStock !== null && p.activeStock !== "" && Number.isFinite(Number(p.activeStock))
                          ? Math.max(0, Math.floor(Number(p.activeStock)))
                          : null,
                        stock: p.stock !== undefined && p.stock !== null && p.stock !== "" && Number.isFinite(Number(p.stock))
                          ? Math.max(0, Math.floor(Number(p.stock)))
                          : null,
                        length: p.length !== undefined && p.length !== null && p.length !== "" && Number.isFinite(Number(p.length)) && Number(p.length) > 0
                          ? Number(p.length)
                          : null,
                        width: p.width !== undefined && p.width !== null && p.width !== "" && Number.isFinite(Number(p.width)) && Number(p.width) > 0
                          ? Number(p.width)
                          : null,
                        height: p.height !== undefined && p.height !== null && p.height !== "" && Number.isFinite(Number(p.height)) && Number(p.height) > 0
                          ? Number(p.height)
                          : null,
                        actualWeight: p.actualWeight !== undefined && p.actualWeight !== null && p.actualWeight !== "" && Number.isFinite(Number(p.actualWeight)) && Number(p.actualWeight) > 0
                          ? Number(p.actualWeight)
                          : null,
                        weightUnit: (p.weightUnit === "kg" ? "kg" : p.weightUnit === "g" ? "g" : null) as "g" | "kg" | null,
                      }
                    })
                    .sort((a, b) => a.quantity - b.quantity)
                }
              }
            } catch {}

            // GST & Tax details (columns AB-AI, indices 27-34)
            const hsn = (r[27] || "").trim() || undefined
            const igstRate = parseSheetNumber(r[28]) ?? undefined
            const cess = parseSheetNumber(r[29]) ?? undefined
            const grossAmount = parseSheetNumber(r[30]) ?? undefined
            const discountAmount = parseSheetNumber(r[31]) ?? undefined
            const taxableValue = parseSheetNumber(r[32]) ?? undefined
            const igstAmount = parseSheetNumber(r[33]) ?? undefined
            const cgstAmount = parseSheetNumber(r[34]) ?? undefined

            return {
              rowIndex,
              id: productId,
              productId,
              name: productName,
              productName,
              slug,
              handle: slug,
              sku,
              partNumber: sku,
              category,
              shortDescription,
              description,
              price,
              discountPrice,
              activeStock,
              stock,
              inStock: status === "Active" && stock > 0,
              imageUrl: resolvedImageUrl,
              primaryImage,
              additionalImages,
              primaryVideo,
              additionalVideos,
              reviews,
              howToUse,
              colors,
              packOptions,
              averageRating,
              reviewCount,
              status,
              createdAt,
              updatedAt,
              length,
              width,
              height,
              actualWeight,
              weightUnit,
              hsn,
              igstRate,
              cess,
              grossAmount,
              discountAmount,
              taxableValue,
              igstAmount,
              cgstAmount,
            }
          } else {
            // Legacy 8-column layout
            const name = r[0] ?? ""
            const category = r[1] ?? ""
            const description = r[2] ?? ""
            const imageUrl = r[3] ?? ""
            const price = parseSheetNumber(r[4]) ?? 0
            const handle = r[5] ?? slugify(name)
            const inStock = (r[6] ?? "true").toLowerCase() !== "false"
            const partNumber = r[7] ?? ""

            return {
              rowIndex,
              id: String(i + 1),
              productId: String(i + 1),
              name,
              productName: name,
              category,
              description,
              imageUrl,
              primaryImage: imageUrl,
              price,
              handle,
              slug: handle,
              inStock,
              stock: inStock ? 100 : 0,
              reviews: [],
              howToUse: [],
              averageRating: 0,
              reviewCount: 0,
              status: (inStock ? "Active" : "Inactive") as "Active" | "Inactive",
              partNumber,
              sku: partNumber,
            }
          }
        })
        .filter((p) => Boolean(p.name && p.name.trim() !== ""))

      productsCache = { data: products, timestamp: Date.now() }
      return products
    } catch (err) {
      console.warn("Failed to fetch products from Google Sheets:", err)
      return productsCache?.data ?? []
    } finally {
      productsInflight = null
    }
  })()

  return productsInflight
}

export async function getProducts(includeInactive = false): Promise<Product[]> {
  const products = await fetchAllProductsFromSheets()
  if (!includeInactive) {
    return products.filter((p) => p.status !== "Inactive")
  }
  return products
}

export async function getProductByHandle(handle: string): Promise<Product | null> {
  const products = await getProducts(true)
  return products.find((p) => p.handle === handle || p.slug === handle || p.id === handle) ?? null
}

export async function getProductById(productId: string): Promise<Product | null> {
  const products = await getProducts(true)
  return products.find((p) => p.id === productId || p.productId === productId || String(p.rowIndex) === productId) ?? null
}

export async function getProductMetrics(): Promise<{
  total: number
  active: number
  inactive: number
  outOfStock: number
}> {
  const all = await getProducts(true)
  let active = 0
  let inactive = 0
  let outOfStock = 0

  for (const p of all) {
    if (p.status === "Inactive") {
      inactive++
    } else {
      active++
      if ((p.stock ?? 0) <= 0) {
        outOfStock++
      }
    }
  }

  return {
    total: all.length,
    active,
    inactive,
    outOfStock,
  }
}

export async function createProduct(product: {
  productId?: string
  productName: string
  slug?: string
  sku?: string
  category: string
  shortDescription?: string
  description?: string
  price: number
  discountPrice?: number
  stock?: number
  activeStock?: number
  primaryImage?: string
  additionalImages?: ProductMediaItem[]
  primaryVideo?: string
  additionalVideos?: ProductVideoItem[]
  reviews?: ProductReviewItem[]
  howToUse?: ProductHowToStep[]
  colors?: ProductColorVariant[]
  packOptions?: ProductPackOption[]
  status?: "Active" | "Inactive"
  length?: number
  width?: number
  height?: number
  actualWeight?: number
  weightUnit?: "g" | "kg" | string
  hsn?: string
  igstRate?: number
  cess?: number
  grossAmount?: number
  discountAmount?: number
  taxableValue?: number
  igstAmount?: number
  cgstAmount?: number
}): Promise<Product> {
  if (!isSheetsConfigured()) throw new Error("Google Sheets not configured")
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const productId = product.productId || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  const slug = product.slug ? slugify(product.slug) : slugify(product.productName)
  const sku = product.sku || ""
  const category = product.category || "General"
  const shortDescription = product.shortDescription || ""
  const description = product.description || ""
  const price = product.price || 0
  const discountPrice = product.discountPrice != null ? product.discountPrice : ""
  // Active Stock: manager-set physical quantity
  const activeStockVal = product.activeStock != null ? product.activeStock : (product.stock != null ? product.stock : 0)
  // Passive Stock = Active Stock (at creation; decremented by orders later)
  const stock = product.stock != null ? product.stock : activeStockVal
  const primaryImage = product.primaryImage || (product.additionalImages?.[0]?.url || "")
  const additionalImagesJson = product.additionalImages ? JSON.stringify(product.additionalImages) : "[]"
  const primaryVideo = product.primaryVideo || (product.additionalVideos?.[0]?.url || "")
  const additionalVideosJson = product.additionalVideos ? JSON.stringify(product.additionalVideos) : "[]"
  const reviewsJson = product.reviews ? JSON.stringify(product.reviews) : "[]"
  const howToUseJson = product.howToUse ? JSON.stringify(product.howToUse) : "[]"
  const colorsJson = product.colors ? JSON.stringify(product.colors) : "[]"
  const packOptionsJson = product.packOptions ? JSON.stringify(product.packOptions) : "[]"
  const status = product.status || "Active"
  const lengthVal = product.length != null && product.length > 0 ? product.length : ""
  const widthVal = product.width != null && product.width > 0 ? product.width : ""
  const heightVal = product.height != null && product.height > 0 ? product.height : ""
  const actualWeightVal = product.actualWeight != null && product.actualWeight > 0 ? product.actualWeight : ""
  const weightUnitVal = product.weightUnit || (actualWeightVal ? "g" : "")
  const hsnVal = (product.hsn || "").trim()
  const igstRateVal = product.igstRate != null ? product.igstRate : ""
  const cessVal = product.cess != null ? product.cess : ""
  const grossAmountVal = product.grossAmount != null ? product.grossAmount : ""
  const discountAmountVal = product.discountAmount != null ? product.discountAmount : ""
  const taxableValueVal = product.taxableValue != null ? product.taxableValue : ""
  const igstAmountVal = product.igstAmount != null ? product.igstAmount : ""
  const cgstAmountVal = product.cgstAmount != null ? product.cgstAmount : ""
  const now = new Date().toISOString()

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Products!A:AI",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          productId,
          product.productName,
          slug,
          sku,
          category,
          shortDescription,
          description,
          price,
          discountPrice,
          stock,
          primaryImage,
          additionalImagesJson,
          primaryVideo,
          additionalVideosJson,
          status,
          now,
          now,
          reviewsJson,
          howToUseJson,
          colorsJson,
          activeStockVal,
          lengthVal,
          widthVal,
          heightVal,
          actualWeightVal,
          weightUnitVal,
          packOptionsJson,
          hsnVal,
          igstRateVal,
          cessVal,
          grossAmountVal,
          discountAmountVal,
          taxableValueVal,
          igstAmountVal,
          cgstAmountVal,
        ],
      ],
    },
  })

  invalidateProductsCache()

  return {
    id: productId,
    productId,
    name: product.productName,
    productName: product.productName,
    slug,
    handle: slug,
    sku,
    partNumber: sku,
    category,
    shortDescription,
    description,
    price,
    discountPrice: typeof discountPrice === "number" ? discountPrice : undefined,
    activeStock: activeStockVal,
    stock,
    inStock: status === "Active" && stock > 0,
    imageUrl: primaryImage,
    primaryImage,
    additionalImages: product.additionalImages,
    primaryVideo,
    additionalVideos: product.additionalVideos,
    reviews: product.reviews ?? [],
    howToUse: product.howToUse ?? [],
    colors: product.colors ?? [],
    packOptions: product.packOptions ?? [],
    status,
    createdAt: now,
    updatedAt: now,
    length: typeof lengthVal === "number" ? lengthVal : undefined,
    width: typeof widthVal === "number" ? widthVal : undefined,
    height: typeof heightVal === "number" ? heightVal : undefined,
    actualWeight: typeof actualWeightVal === "number" ? actualWeightVal : undefined,
    weightUnit: weightUnitVal || undefined,
    hsn: hsnVal || undefined,
    igstRate: typeof igstRateVal === "number" ? igstRateVal : undefined,
    cess: typeof cessVal === "number" ? cessVal : undefined,
    grossAmount: typeof grossAmountVal === "number" ? grossAmountVal : undefined,
    discountAmount: typeof discountAmountVal === "number" ? discountAmountVal : undefined,
    taxableValue: typeof taxableValueVal === "number" ? taxableValueVal : undefined,
    igstAmount: typeof igstAmountVal === "number" ? igstAmountVal : undefined,
    cgstAmount: typeof cgstAmountVal === "number" ? cgstAmountVal : undefined,
  }
}

export async function updateProductById(
  productId: string,
  updates: Partial<Product>
): Promise<Product | null> {
  if (!isSheetsConfigured()) throw new Error("Google Sheets not configured")
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const existing = await getProductById(productId)
  if (!existing || !existing.rowIndex) return null

  const updatedName = updates.productName ?? updates.name ?? existing.name
  const updatedSlug = updates.slug ?? updates.handle ?? existing.handle
  const updatedSku = updates.sku ?? updates.partNumber ?? existing.sku ?? ""
  const updatedCategory = updates.category ?? existing.category
  const updatedShortDesc = updates.shortDescription ?? existing.shortDescription ?? ""
  const updatedDesc = updates.description ?? existing.description
  const updatedPrice = updates.price ?? existing.price
  const updatedDiscount = updates.discountPrice !== undefined ? updates.discountPrice : existing.discountPrice
  const updatedStock = updates.stock !== undefined ? updates.stock : (existing.stock ?? (existing.inStock ? 50 : 0))
  const updatedActiveStock = updates.activeStock !== undefined ? updates.activeStock : existing.activeStock
  const updatedPrimaryImage = updates.primaryImage ?? updates.imageUrl ?? existing.primaryImage ?? existing.imageUrl
  const updatedAdditionalImages = updates.additionalImages ?? existing.additionalImages ?? []
  const updatedPrimaryVideo = updates.primaryVideo ?? existing.primaryVideo ?? ""
  const updatedAdditionalVideos = updates.additionalVideos ?? existing.additionalVideos ?? []
  const updatedReviews = updates.reviews ?? existing.reviews ?? []
  const updatedHowToUse = updates.howToUse ?? existing.howToUse ?? []
  const updatedColors = updates.colors !== undefined ? updates.colors : (existing.colors ?? [])
  const updatedPackOptions = updates.packOptions !== undefined ? updates.packOptions : (existing.packOptions ?? [])
  const updatedStatus = updates.status ?? existing.status ?? "Active"
  const now = new Date().toISOString()

  const updatedLength = updates.length !== undefined ? updates.length : existing.length
  const updatedWidth = updates.width !== undefined ? updates.width : existing.width
  const updatedHeight = updates.height !== undefined ? updates.height : existing.height
  const updatedWeight = updates.actualWeight !== undefined ? updates.actualWeight : existing.actualWeight
  const updatedWeightUnit = updates.weightUnit !== undefined ? updates.weightUnit : (existing.weightUnit || (updatedWeight ? "g" : ""))
  const updatedHsn = updates.hsn !== undefined ? updates.hsn.trim() : (existing.hsn ?? "")
  const updatedIgstRate = updates.igstRate !== undefined ? updates.igstRate : existing.igstRate
  const updatedCess = updates.cess !== undefined ? updates.cess : existing.cess
  const updatedGrossAmount = updates.grossAmount !== undefined ? updates.grossAmount : existing.grossAmount
  const updatedDiscountAmount = updates.discountAmount !== undefined ? updates.discountAmount : existing.discountAmount
  const updatedTaxableValue = updates.taxableValue !== undefined ? updates.taxableValue : existing.taxableValue
  const updatedIgstAmount = updates.igstAmount !== undefined ? updates.igstAmount : existing.igstAmount
  const updatedCgstAmount = updates.cgstAmount !== undefined ? updates.cgstAmount : existing.cgstAmount

  const rowValues = [
    existing.id,
    updatedName,
    updatedSlug,
    updatedSku,
    updatedCategory,
    updatedShortDesc,
    updatedDesc,
    updatedPrice,
    updatedDiscount != null ? updatedDiscount : "",
    updatedStock,
    updatedPrimaryImage,
    JSON.stringify(updatedAdditionalImages),
    updatedPrimaryVideo,
    JSON.stringify(updatedAdditionalVideos),
    updatedStatus,
    existing.createdAt || now,
    now,
    JSON.stringify(updatedReviews),
    JSON.stringify(updatedHowToUse),
    JSON.stringify(updatedColors),
    updatedActiveStock != null ? updatedActiveStock : "",
    updatedLength != null && updatedLength > 0 ? updatedLength : "",
    updatedWidth != null && updatedWidth > 0 ? updatedWidth : "",
    updatedHeight != null && updatedHeight > 0 ? updatedHeight : "",
    updatedWeight != null && updatedWeight > 0 ? updatedWeight : "",
    updatedWeightUnit || "",
    JSON.stringify(updatedPackOptions),
    updatedHsn,
    updatedIgstRate != null ? updatedIgstRate : "",
    updatedCess != null ? updatedCess : "",
    updatedGrossAmount != null ? updatedGrossAmount : "",
    updatedDiscountAmount != null ? updatedDiscountAmount : "",
    updatedTaxableValue != null ? updatedTaxableValue : "",
    updatedIgstAmount != null ? updatedIgstAmount : "",
    updatedCgstAmount != null ? updatedCgstAmount : "",
  ]

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Products!A${existing.rowIndex}:AI${existing.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [rowValues],
    },
  })

  invalidateProductsCache()

  return {
    ...existing,
    name: updatedName,
    productName: updatedName,
    slug: updatedSlug,
    handle: updatedSlug,
    sku: updatedSku,
    partNumber: updatedSku,
    category: updatedCategory,
    shortDescription: updatedShortDesc,
    description: updatedDesc,
    price: updatedPrice,
    discountPrice: updatedDiscount,
    activeStock: updatedActiveStock,
    stock: updatedStock,
    inStock: updatedStatus === "Active" && updatedStock > 0,
    primaryImage: updatedPrimaryImage,
    imageUrl: updatedPrimaryImage,
    additionalImages: updatedAdditionalImages,
    primaryVideo: updatedPrimaryVideo,
    additionalVideos: updatedAdditionalVideos,
    reviews: updatedReviews,
    howToUse: updatedHowToUse,
    colors: updatedColors,
    packOptions: updatedPackOptions,
    status: updatedStatus,
    updatedAt: now,
    length: typeof updatedLength === "number" ? updatedLength : undefined,
    width: typeof updatedWidth === "number" ? updatedWidth : undefined,
    height: typeof updatedHeight === "number" ? updatedHeight : undefined,
    actualWeight: typeof updatedWeight === "number" ? updatedWeight : undefined,
    weightUnit: updatedWeightUnit || undefined,
    hsn: updatedHsn || undefined,
    igstRate: typeof updatedIgstRate === "number" ? updatedIgstRate : undefined,
    cess: typeof updatedCess === "number" ? updatedCess : undefined,
    grossAmount: typeof updatedGrossAmount === "number" ? updatedGrossAmount : undefined,
    discountAmount: typeof updatedDiscountAmount === "number" ? updatedDiscountAmount : undefined,
    taxableValue: typeof updatedTaxableValue === "number" ? updatedTaxableValue : undefined,
    igstAmount: typeof updatedIgstAmount === "number" ? updatedIgstAmount : undefined,
    cgstAmount: typeof updatedCgstAmount === "number" ? updatedCgstAmount : undefined,
  }
}

export interface ManagerReviewEntry {
  id: string
  productId: string
  productName: string
  productHandle: string
  productSku: string
  customerId?: string
  reviewerName: string
  reviewerEmail?: string
  orderId?: string
  verified: boolean
  title: string
  description: string
  rating: number
  createdAt?: string
}

export interface ManagerProductReviewOption {
  productId: string
  productName: string
  productHandle: string
  productSku: string
  reviewCount: number
  averageRating: number
}

export interface ManagerReviewsPayload {
  reviews: ManagerReviewEntry[]
  productOptions: ManagerProductReviewOption[]
  stats: {
    totalReviews: number
    verifiedReviews: number
    averageRating: number
    reviewedProductsCount: number
  }
}

export function buildProductManagerReviewsData(
  products: Product[],
  productIdFilter?: string
): ManagerReviewsPayload {
  const cleanFilter = productIdFilter?.trim() || ""
  const allReviews: ManagerReviewEntry[] = []

  const productOptions: ManagerProductReviewOption[] = products.map((p) => {
    const resolvedProductId = p.productId || p.id
    const prodReviews = Array.isArray(p.reviews)
      ? p.reviews.filter((rev) => !rev.productId || rev.productId === resolvedProductId)
      : []

    let sumRating = 0
    for (const rev of prodReviews) {
      const rating = Math.min(5, Math.max(1, Math.round(Number(rev.rating) || 0)))
      sumRating += rating
      allReviews.push({
        id: rev.id,
        productId: resolvedProductId,
        productName: p.name,
        productHandle: p.handle,
        productSku: p.sku || p.partNumber || "",
        customerId: rev.customerId,
        reviewerName: rev.reviewerName || "CLASPO Customer",
        reviewerEmail: rev.reviewerEmail,
        orderId: rev.orderId,
        verified: rev.verified ?? Boolean(rev.orderId),
        title: rev.title || "",
        description: rev.description || "",
        rating,
        createdAt: rev.createdAt,
      })
    }

    const reviewCount = prodReviews.length
    return {
      productId: resolvedProductId,
      productName: p.name,
      productHandle: p.handle,
      productSku: p.sku || p.partNumber || "",
      reviewCount,
      averageRating: reviewCount > 0 ? sumRating / reviewCount : 0,
    }
  })

  allReviews.sort((a, b) => {
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0
    return tb - ta
  })

  const filteredReviews = cleanFilter
    ? allReviews.filter((r) => r.productId === cleanFilter)
    : allReviews

  const totalReviews = filteredReviews.length
  const verifiedReviews = filteredReviews.filter((r) => r.verified).length
  const averageRating =
    totalReviews > 0
      ? filteredReviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews
      : 0
  const reviewedProductsCount = new Set(allReviews.map((r) => r.productId)).size

  return {
    reviews: filteredReviews,
    productOptions,
    stats: {
      totalReviews,
      verifiedReviews,
      averageRating,
      reviewedProductsCount,
    },
  }
}

export async function deleteProductById(
  productId: string,
  softDelete = true
): Promise<boolean> {
  if (!isSheetsConfigured()) return false
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const existing = await getProductById(productId)
  if (!existing || !existing.rowIndex) return false

  if (softDelete) {
    // Soft delete: set status to Inactive so historical orders and links are protected
    await updateProductById(productId, { status: "Inactive" })
    return true
  }

  // Hard delete if explicitly requested
  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId })
  const sheet = spreadsheet.data.sheets?.find((s) => s.properties?.title === "Products")
  const sheetId = sheet?.properties?.sheetId
  if (sheetId === undefined) return false

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId: sheetId,
              dimension: "ROWS",
              startIndex: existing.rowIndex - 1,
              endIndex: existing.rowIndex,
            },
          },
        },
      ],
    },
  })

  invalidateProductsCache()

  return true
}

export async function appendProduct(product: Omit<Product, "id">): Promise<void> {
  await createProduct({
    productName: product.name,
    category: product.category,
    description: product.description,
    price: product.price,
    primaryImage: product.imageUrl,
    slug: product.handle,
    sku: product.partNumber,
    stock: product.inStock ? 50 : 0,
    status: product.inStock ? "Active" : "Inactive",
  })
}

export async function updateProduct(rowIndex: number, product: Omit<Product, "id">): Promise<void> {
  const products = await getProducts(true)
  const target = products.find((p) => p.rowIndex === rowIndex)
  if (target) {
    await updateProductById(target.id, {
      name: product.name,
      category: product.category,
      description: product.description,
      price: product.price,
      primaryImage: product.imageUrl,
      imageUrl: product.imageUrl,
      handle: product.handle,
      sku: product.partNumber,
      stock: product.inStock ? 50 : 0,
      status: product.inStock ? "Active" : "Inactive",
    })
  }
}

export async function deleteProduct(rowIndex: number): Promise<void> {
  const products = await getProducts(true)
  const target = products.find((p) => p.rowIndex === rowIndex)
  if (target) {
    await deleteProductById(target.id, true)
  }
}

// ── Blogs ─────────────────────────────────────────────────────────────────────
// Column layout (12 cols): blogId | title | keywords | slug | publishDate | content | metaDescription | imageUrl | imagePublicId | published | createdAt | updatedAt
// Legacy rows (8 cols): title | keywords | slug | publishDate | content | metaDescription | imageUrl | published
// Detection: if col A looks like a date or plain text (not a blog_... id), treat as legacy row.

function parseBlogRow(r: string[], i: number): Blog {
  const isNewSchema = r[0]?.startsWith("blog_") || r[0]?.startsWith("BLG-")
  if (isNewSchema) {
    return {
      rowIndex: i + 2,
      blogId: r[0] ?? "",
      title: r[1] ?? "",
      keywords: r[2] ?? "",
      slug: r[3] ?? slugify(r[1] ?? ""),
      publishDate: r[4] ?? "",
      content: r[5] ?? "",
      metaDescription: r[6] ?? "",
      imageUrl: r[7] ?? "",
      imagePublicId: r[8] ?? "",
      published: (r[9] ?? "true").toLowerCase() !== "false",
      createdAt: r[10] ?? "",
      updatedAt: r[11] ?? "",
    }
  }
  // Legacy 8-col row (title first)
  return {
    rowIndex: i + 2,
    blogId: slugify(r[0] ?? ""),
    title: r[0] ?? "",
    keywords: r[1] ?? "",
    slug: r[2] ?? slugify(r[0] ?? ""),
    publishDate: r[3] ?? "",
    content: r[4] ?? "",
    metaDescription: r[5] ?? "",
    imageUrl: r[6] ?? "",
    imagePublicId: "",
    published: (r[7] ?? "true").toLowerCase() !== "false",
    createdAt: r[3] ?? "",
    updatedAt: r[3] ?? "",
  }
}

const fetchBlogsFromSheets = withTTL(async (publishedOnly = false): Promise<Blog[]> => {
  if (!isSheetsConfigured()) {
    return []
  }
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Blogs!A2:L",
    })

    const rows = res.data.values ?? []
    return rows
      .map((r, i) => parseBlogRow(r as string[], i))
      .filter((b) => b.title !== "")
      .filter((b) => !publishedOnly || b.published)
  } catch (err) {
    console.warn("Failed to fetch blogs from Google Sheets:", err)
    return []
  }
})

export function invalidateBlogsCache() {
  fetchBlogsFromSheets.invalidate()
}

export const getBlogs = cache(fetchBlogsFromSheets)

export async function getBlogBySlug(slug: string): Promise<Blog | null> {
  const blogs = await getBlogs()
  return blogs.find((b) => b.slug === slug) ?? null
}

export async function getBlogById(blogId: string): Promise<Blog | null> {
  const blogs = await getBlogs()
  return blogs.find((b) => b.blogId === blogId || b.slug === blogId) ?? null
}

export async function appendBlog(blog: Omit<Blog, "rowIndex">): Promise<Blog> {
  const now = new Date().toISOString()
  const blogId = blog.blogId || `blog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  const slug = blog.slug || slugify(blog.title)
  const publishDate = blog.publishDate || now.split("T")[0]

  if (isSheetsConfigured()) {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "Blogs!A:L",
      valueInputOption: "RAW",
      requestBody: {
        values: [
          [
            blogId,
            blog.title,
            blog.keywords ?? "",
            slug,
            publishDate,
            blog.content,
            blog.metaDescription ?? "",
            blog.imageUrl ?? "",
            blog.imagePublicId ?? "",
            blog.published !== false ? "true" : "false",
            now,
            now,
          ],
        ],
      },
    })
  }

  // Invalidate blog cache on write
  invalidateBlogsCache()

  return { ...blog, blogId, slug, publishDate, createdAt: now, updatedAt: now }
}

export async function updateBlog(rowIndex: number, updates: Partial<Blog>): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const now = new Date().toISOString()

  // Read existing row first to merge
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `Blogs!A${rowIndex}:L${rowIndex}`,
  })
  const existing = (res.data.values?.[0] ?? []) as string[]
  const current = parseBlogRow(existing, rowIndex - 2)

  const merged = {
    blogId: current.blogId,
    title: updates.title ?? current.title,
    keywords: updates.keywords ?? current.keywords,
    slug: updates.slug ?? current.slug,
    publishDate: updates.publishDate ?? current.publishDate,
    content: updates.content ?? current.content,
    metaDescription: updates.metaDescription ?? current.metaDescription,
    imageUrl: updates.imageUrl ?? current.imageUrl,
    imagePublicId: updates.imagePublicId ?? current.imagePublicId,
    published: updates.published !== undefined ? updates.published : current.published,
    createdAt: current.createdAt,
    updatedAt: now,
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Blogs!A${rowIndex}:L${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          merged.blogId,
          merged.title,
          merged.keywords,
          merged.slug,
          merged.publishDate,
          merged.content,
          merged.metaDescription,
          merged.imageUrl,
          merged.imagePublicId,
          merged.published ? "true" : "false",
          merged.createdAt,
          merged.updatedAt,
        ],
      ],
    },
  })

  invalidateBlogsCache()
}

export async function deleteBlog(rowIndex: number): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId })
  const sheet = spreadsheet.data.sheets?.find((s) => s.properties?.title === "Blogs")
  const sheetId = sheet?.properties?.sheetId
  if (sheetId === undefined) throw new Error("Blogs sheet not found")

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId: sheetId,
              dimension: "ROWS",
              startIndex: rowIndex - 1,
              endIndex: rowIndex,
            },
          },
        },
      ],
    },
  })

  invalidateBlogsCache()
}

export async function updateBlogPublished(rowIndex: number, published: boolean): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const now = new Date().toISOString()

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "RAW",
      data: [
        { range: `Blogs!J${rowIndex}`, values: [[published ? "true" : "false"]] },
        { range: `Blogs!L${rowIndex}`, values: [[now]] },
      ],
    },
  })

  invalidateBlogsCache()
}

// ── Inquiries ─────────────────────────────────────────────────────────────────
export async function appendInquiry(
  inq: Omit<Inquiry, "id" | "submittedAt" | "status">
): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Inquiries!A:G",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          `INQ-${Date.now()}`,
          inq.name,
          inq.email,
          inq.subject,
          inq.message,
          now,
          "New",
        ],
      ],
    },
  })
}

export const getAllInquiries = withTTL(
  async (): Promise<(Inquiry & { rowIndex: number })[]> => {
    if (!isSheetsConfigured()) return []
    try {
      await ensureAllSheetsInitialized()
      const auth = getAuth()
      const sheets = google.sheets({ version: "v4", auth })
      const spreadsheetId = getSheetId()

      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: "Inquiries!A2:G",
      })

      const rows = res.data.values ?? []
      return rows
        .map((r, i) => ({
          rowIndex: i + 2,
          id: r[0] ?? "",
          name: r[1] ?? "",
          email: r[2] ?? "",
          subject: r[3] ?? "",
          message: r[4] ?? "",
          submittedAt: r[5] ?? "",
          status: r[6] ?? "New",
        }))
        .filter((r) => r.id !== "")
    } catch {
      return []
    }
  }
)

export async function updateInquiryStatus(rowIndex: number, status: string): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Inquiries!G${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: { values: [[status]] },
  })
}

// ── Quotes ────────────────────────────────────────────────────────────────────
export async function appendQuote(
  q: Omit<Quote, "id" | "submittedAt" | "status">
): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Quotes!A:K",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          `QUO-${Date.now()}`,
          q.name,
          q.email,
          q.phone,
          q.company,
          q.application,
          q.quantity,
          q.description,
          now,
          "New",
          q.hasAttachment ?? "No",
        ],
      ],
    },
  })
}

export const getAllQuotes = withTTL(async (): Promise<(Quote & { rowIndex: number })[]> => {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Quotes!A2:K",
    })

    const rows = res.data.values ?? []
    return rows
      .map((r, i) => ({
        rowIndex: i + 2,
        id: r[0] ?? "",
        name: r[1] ?? "",
        email: r[2] ?? "",
        phone: r[3] ?? "",
        company: r[4] ?? "",
        application: r[5] ?? "",
        quantity: r[6] ?? "",
        description: r[7] ?? "",
        submittedAt: r[8] ?? "",
        status: r[9] ?? "New",
        hasAttachment: r[10] ?? "No",
      }))
      .filter((r) => r.id !== "")
  } catch {
    return []
  }
})

export async function updateQuoteStatus(rowIndex: number, status: string): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Quotes!J${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: { values: [[status]] },
  })
}

// ── Subscribers ───────────────────────────────────────────────────────────────
export async function appendSubscriber(
  sub: Omit<Subscriber, "id" | "submittedAt" | "status">
): Promise<void> {
  if (!isSheetsConfigured()) return
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Subscribers!A:E",
    valueInputOption: "RAW",
    requestBody: {
      values: [[`SUB-${Date.now()}`, sub.email, sub.source, now, "Active"]],
    },
  })
}

export const getAllSubscribers = withTTL(
  async (): Promise<(Subscriber & { rowIndex: number })[]> => {
    if (!isSheetsConfigured()) return []
    try {
      await ensureAllSheetsInitialized()
      const auth = getAuth()
      const sheets = google.sheets({ version: "v4", auth })
      const spreadsheetId = getSheetId()

      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: "Subscribers!A2:E",
      })

      const rows = res.data.values ?? []
      return rows
        .map((r, i) => ({
          rowIndex: i + 2,
          id: r[0] ?? "",
          email: r[1] ?? "",
          source: r[2] ?? "",
          submittedAt: r[3] ?? "",
          status: r[4] ?? "Active",
        }))
        .filter((r) => r.id !== "")
    } catch {
      return []
    }
  }
)

// ── Visitor Events ────────────────────────────────────────────────────────────
export async function appendVisitorEvent(event: VisitorEvent): Promise<void> {
  if (!isSheetsConfigured()) return
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const now = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "VisitorEvents!A:G",
      valueInputOption: "RAW",
      requestBody: {
        values: [
          [
            `EVT-${Date.now()}`,
            event.page,
            event.referrer,
            event.utmSource,
            event.utmMedium,
            event.utmCampaign,
            now,
          ],
        ],
      },
    })
  } catch (err) {
    console.warn("[visitor-event] Failed to record visitor event:", err instanceof Error ? err.message : err)
  }
}

// ── Daily Business Analytics (IST) ────────────────────────────────────────────

export type AnalyticsMetricKey =
  | "totalOrders"
  | "successfulPayments"
  | "pendingOrders"
  | "cancelledOrders"
  | "revenue"
  | "wishlistActivity"
  | "cartActivity"

export interface TodayBusinessAnalytics {
  dateIST: string
  displayDate: string
  lastUpdatedAt: string
  lastUpdatedIST: string
  cards: {
    totalOrders: number
    successfulPayments: number
    pendingOrders: number
    cancelledOrders: number
    revenue: number
    cartActivity: number
    cartAdditions: number
    cartRemovals: number
    wishlistActivity: number
    wishlistAdditions: number
    wishlistRemovals: number
  }
}

export interface AnalyticsDetailPagination {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface TodayAnalyticsDetailsResponse {
  metric: AnalyticsMetricKey
  dateIST: string
  displayDate: string
  lastUpdatedIST: string
  rows: Record<string, string | number>[]
  pagination: AnalyticsDetailPagination
}

function parseQuantityFromDescription(description: string): number {
  const match = description.match(/\(Qty:\s*(\d+)\)/i)
  if (match) {
    const qty = parseInt(match[1], 10)
    if (Number.isFinite(qty) && qty > 0) return qty
  }
  return 1
}

function parseProductNameFromDescription(description: string, activityType: string): string {
  const raw = String(description || "").trim()
  if (!raw) return "—"

  if (activityType === "CART_ADD" || activityType === "CART_REMOVE") {
    const cleaned = raw
      .replace(/^(Added|Removed)\s+/i, "")
      .replace(/\s*\(Qty:\s*\d+\)/gi, "")
      .replace(/\s+(to|from)\s+cart$/i, "")
      .trim()
    return cleaned || raw
  }

  // WISHLIST_ADD / WISHLIST_REMOVE: "Added item (<id>) to wishlist" or with product name
  const cleaned = raw
    .replace(/^(Added|Removed)\s+item\s*\(/i, "")
    .replace(/\)\s+(to|from)\s+wishlist$/i, "")
    .replace(/^(Added|Removed)\s+/i, "")
    .replace(/\s+(to|from)\s+wishlist$/i, "")
    .trim()
  return cleaned || raw
}

function formatISTDateTimeCell(timestamp: string | undefined): string {
  const parsed = parseFlexibleTimestamp(timestamp)
  if (!parsed) return timestamp || "—"
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(parsed)
}

function classifyOrderForToday(order: Order): "cancelled" | "paid" | "pending" {
  const orderStatus = (order.orderStatus || "").trim().toLowerCase()
  const paymentStatus = (order.paymentStatus || "").trim().toLowerCase()
  const cancellationStatus = (order.cancellationStatus || "").trim().toLowerCase()

  const isCancelled =
    orderStatus === "cancelled" ||
    orderStatus === "rejected" ||
    cancellationStatus === "cancelled" ||
    cancellationStatus === "approved"

  if (isCancelled) return "cancelled"

  const isPaid =
    paymentStatus === "paid" || paymentStatus === "captured" || paymentStatus === "success"

  return isPaid ? "paid" : "pending"
}

const getTodayUserActivityEvents = withTTL(async (dateIST: string): Promise<UserActivityRecord[]> => {
  if (!isSheetsConfigured()) return []

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "User Activity!A2:E",
  })
  const rows = res.data.values ?? []
  const seenIds = new Set<string>()
  const result: UserActivityRecord[] = []

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    const activityId = String(r[0] ?? "").trim()
    const userId = String(r[1] ?? "").trim()
    const activityType = String(r[2] ?? "").trim()
    const description = String(r[3] ?? "").trim()
    const createdAt = String(r[4] ?? "").trim()

    if (!activityId || seenIds.has(activityId)) continue
    if (
      activityType !== "CART_ADD" &&
      activityType !== "CART_REMOVE" &&
      activityType !== "WISHLIST_ADD" &&
      activityType !== "WISHLIST_REMOVE"
    ) {
      continue
    }
    if (!isTimestampInISTDate(createdAt, dateIST)) continue

    seenIds.add(activityId)
    result.push({
      rowIndex: i + 2,
      activityId,
      userId,
      activityType,
      description,
      createdAt,
    })
  }

  return result
}, 20_000)

export async function recordDailyVisit(_options: { isUniqueVisitor: boolean }): Promise<void> {
  // Retained as no-op for backward compatibility if called externally
  return Promise.resolve()
}

/**
 * Aggregates Today's Business Analytics in IST (00:00:00 – 23:59:59 IST).
 * Server-side only; never exposes raw customer PII.
 */
export async function getTodayBusinessAnalytics(forceRefresh = false): Promise<TodayBusinessAnalytics> {
  if (forceRefresh) {
    getTodayUserActivityEvents.invalidate()
    getAllOrders.invalidate()
  }

  const now = new Date()
  const dateIST = getISTDateKey(now)

  const [activityEvents, allOrders] = await Promise.all([
    getTodayUserActivityEvents(dateIST).catch(() => []),
    getAllOrders().catch(() => []),
  ])

  let cartAdditions = 0
  let cartRemovals = 0
  let wishlistAdditions = 0
  let wishlistRemovals = 0

  for (const evt of activityEvents) {
    if (evt.activityType === "CART_ADD") {
      cartAdditions += parseQuantityFromDescription(evt.description)
    } else if (evt.activityType === "CART_REMOVE") {
      cartRemovals += parseQuantityFromDescription(evt.description)
    } else if (evt.activityType === "WISHLIST_ADD") {
      wishlistAdditions += 1
    } else if (evt.activityType === "WISHLIST_REMOVE") {
      wishlistRemovals += 1
    }
  }

  const seenOrderIds = new Set<string>()
  let totalOrders = 0
  let successfulPayments = 0
  let pendingOrders = 0
  let cancelledOrders = 0
  let revenue = 0

  for (const order of allOrders) {
    const oid = (order.orderId || "").trim()
    if (!oid || seenOrderIds.has(oid)) continue
    seenOrderIds.add(oid)

    if (!isTimestampInISTDate(order.createdAt, dateIST)) continue

    totalOrders++
    const bucket = classifyOrderForToday(order)
    if (bucket === "cancelled") {
      cancelledOrders++
    } else if (bucket === "paid") {
      successfulPayments++
      const amt = Number(order.totalAmount) || 0
      if (amt > 0) revenue += amt
    } else {
      pendingOrders++
    }
  }

  return {
    dateIST,
    displayDate: formatISTDisplayDate(now),
    lastUpdatedAt: now.toISOString(),
    lastUpdatedIST: formatISTTime(now),
    cards: {
      totalOrders,
      successfulPayments,
      pendingOrders,
      cancelledOrders,
      revenue: Math.round(revenue * 100) / 100,
      cartActivity: cartAdditions - cartRemovals,
      cartAdditions,
      cartRemovals,
      wishlistActivity: wishlistAdditions - wishlistRemovals,
      wishlistAdditions,
      wishlistRemovals,
    },
  }
}

/**
 * Fetches paginated (10/page, newest first) detail records for a clicked dashboard widget
 * for today's IST date directly from Google Sheets.
 */
export async function getTodayAnalyticsDetails(
  metric: AnalyticsMetricKey,
  page = 1,
  limit = 10,
  forceRefresh = false
): Promise<TodayAnalyticsDetailsResponse> {
  if (forceRefresh) {
    getTodayUserActivityEvents.invalidate()
    getAllOrders.invalidate()
  }

  const now = new Date()
  const dateIST = getISTDateKey(now)
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit) || 10))
  const safePage = Math.max(1, Math.floor(page) || 1)

  if (metric === "wishlistActivity" || metric === "cartActivity") {
    const events = await getTodayUserActivityEvents(dateIST)
    const allowedTypes =
      metric === "wishlistActivity"
        ? new Set(["WISHLIST_ADD", "WISHLIST_REMOVE"])
        : new Set(["CART_ADD", "CART_REMOVE"])

    const filtered = events
      .filter((e) => allowedTypes.has(e.activityType))
      .sort((a, b) => {
        const ta = parseFlexibleTimestamp(a.createdAt)?.getTime() || 0
        const tb = parseFlexibleTimestamp(b.createdAt)?.getTime() || 0
        return tb - ta
      })

    const total = filtered.length
    const totalPages = Math.max(1, Math.ceil(total / safeLimit))
    const clampedPage = Math.min(safePage, totalPages)
    const start = (clampedPage - 1) * safeLimit
    const slice = filtered.slice(start, start + safeLimit)

    // Resolve customer name/email only for the paginated slice
    const users = slice.length > 0 ? await getAllUsers().catch(() => []) : []
    const userMap = new Map(users.map((u) => [u.userId, u]))

    const rows = slice.map((e) => {
      const user = userMap.get(e.userId)
      const customerLabel = user
        ? user.fullName && user.email
          ? `${user.fullName} (${user.email})`
          : user.fullName || user.email
        : e.userId || "Customer"

      const isAdded = e.activityType === "CART_ADD" || e.activityType === "WISHLIST_ADD"
      const base: Record<string, string | number> = {
        activityId: e.activityId,
        customer: customerLabel,
        productName: parseProductNameFromDescription(e.description, e.activityType),
        activityType: isAdded ? "Added" : "Removed",
        activityDate: formatISTDateTimeCell(e.createdAt),
      }
      if (metric === "cartActivity") {
        base.quantity = parseQuantityFromDescription(e.description)
      }
      return base
    })

    return {
      metric,
      dateIST,
      displayDate: formatISTDisplayDate(now),
      lastUpdatedIST: formatISTTime(now),
      rows,
      pagination: { page: clampedPage, limit: safeLimit, total, totalPages },
    }
  }

  // Order-based metrics
  const allOrders = await getAllOrders()
  const seenOrderIds = new Set<string>()
  const todayOrders: Order[] = []

  for (const order of allOrders) {
    const oid = (order.orderId || "").trim()
    if (!oid || seenOrderIds.has(oid)) continue
    seenOrderIds.add(oid)
    if (!isTimestampInISTDate(order.createdAt, dateIST)) continue

    const bucket = classifyOrderForToday(order)
    if (metric === "totalOrders") {
      todayOrders.push(order)
    } else if ((metric === "successfulPayments" || metric === "revenue") && bucket === "paid") {
      todayOrders.push(order)
    } else if (metric === "pendingOrders" && bucket === "pending") {
      todayOrders.push(order)
    } else if (metric === "cancelledOrders" && bucket === "cancelled") {
      todayOrders.push(order)
    }
  }

  todayOrders.sort((a, b) => {
    const ta = parseFlexibleTimestamp(a.createdAt)?.getTime() || 0
    const tb = parseFlexibleTimestamp(b.createdAt)?.getTime() || 0
    return tb - ta
  })

  const total = todayOrders.length
  const totalPages = Math.max(1, Math.ceil(total / safeLimit))
  const clampedPage = Math.min(safePage, totalPages)
  const start = (clampedPage - 1) * safeLimit
  const slice = todayOrders.slice(start, start + safeLimit)

  const rows: Record<string, string | number>[] = slice.map((o): Record<string, string | number> => {
    if (metric === "successfulPayments") {
      return {
        paymentId: o.transactionId || "—",
        orderId: o.orderId,
        customerName: o.customerName || o.email || "Customer",
        paymentAmount: Number(o.totalAmount) || 0,
        paymentStatus: o.paymentStatus || "Paid",
        paymentDate: formatISTDateTimeCell(o.createdAt),
      }
    }
    if (metric === "revenue") {
      return {
        orderId: o.orderId,
        customerName: o.customerName || o.email || "Customer",
        paymentDate: formatISTDateTimeCell(o.createdAt),
        confirmedAmount: Number(o.totalAmount) || 0,
        paymentStatus: o.paymentStatus || "Paid",
      }
    }
    if (metric === "cancelledOrders") {
      return {
        orderId: o.orderId,
        customerName: o.customerName || o.email || "Customer",
        cancellationDate: formatISTDateTimeCell(o.cancellationDate || o.rejectedAt || o.updatedAt || o.createdAt),
        cancellationReason: o.cancellationReason || o.rejectionReason || "—",
        orderAmount: Number(o.totalAmount) || 0,
        cancellationStatus: o.cancellationStatus || o.orderStatus || "Cancelled",
      }
    }
    if (metric === "pendingOrders") {
      return {
        orderId: o.orderId,
        customerName: o.customerName || o.email || "Customer",
        orderDate: formatISTDateTimeCell(o.createdAt),
        orderAmount: Number(o.totalAmount) || 0,
        currentStatus: o.orderStatus || "Pending",
      }
    }
    // totalOrders
    return {
      orderId: o.orderId,
      customerName: o.customerName || o.email || "Customer",
      orderDate: formatISTDateTimeCell(o.createdAt),
      orderStatus: o.orderStatus || "Processing",
      orderAmount: Number(o.totalAmount) || 0,
    }
  })

  return {
    metric,
    dateIST,
    displayDate: formatISTDisplayDate(now),
    lastUpdatedIST: formatISTTime(now),
    rows,
    pagination: { page: clampedPage, limit: safeLimit, total, totalPages },
  }
}

// ── Inventory / Stock Transactions ────────────────────────────────────────────

export interface StockTransactionItem {
  transactionId: string
  eventId: string
  orderId: string
  paymentId: string
  productId: string
  productName: string
  colorName: string
  action: "deduct" | "restore"
  quantity: number
  previousStock: number
  updatedStock: number
  status: string
  createdAt: string
}

export interface StockOrderLineInput {
  productId?: string
  handle?: string
  name?: string
  quantity: number
  colorId?: string
  colorName?: string
  packId?: string
  packQuantity?: number
}

let stockLockChain: Promise<void> = Promise.resolve()

async function withStockLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = stockLockChain
  stockLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

export async function getStockTransactions(): Promise<StockTransactionItem[]> {
  if (!isSheetsConfigured()) return []

  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Stock Transactions!A2:M",
    })

    const rows = res.data.values ?? []
    return rows
      .filter((r) => r[0])
      .map((r) => ({
        transactionId: r[0] ?? "",
        eventId: r[1] ?? "",
        orderId: r[2] ?? "",
        paymentId: r[3] ?? "",
        productId: r[4] ?? "",
        productName: r[5] ?? "",
        colorName: r[6] ?? "",
        action: r[7] === "restore" ? "restore" : "deduct",
        quantity: Number(r[8]) || 0,
        previousStock: Number(r[9]) || 0,
        updatedStock: Number(r[10]) || 0,
        status: r[11] ?? "completed",
        createdAt: r[12] ?? "",
      }))
  } catch (err) {
    console.error("Failed to read Stock Transactions:", err)
    return []
  }
}

async function appendStockTransactions(txs: StockTransactionItem[]): Promise<void> {
  if (txs.length === 0) return
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Stock Transactions!A:M",
    valueInputOption: "RAW",
    requestBody: {
      values: txs.map((tx) => [
        tx.transactionId,
        tx.eventId,
        tx.orderId,
        tx.paymentId,
        tx.productId,
        tx.productName,
        tx.colorName,
        tx.action,
        tx.quantity,
        tx.previousStock,
        tx.updatedStock,
        tx.status,
        tx.createdAt,
      ]),
    },
  })
}

function findProductForStockLine(products: Product[], line: StockOrderLineInput): Product | undefined {
  if (line.productId) {
    const byId = products.find((p) => p.productId === line.productId || p.id === line.productId)
    if (byId) return byId
  }
  if (line.handle) {
    const byHandle = products.find(
      (p) => p.handle === line.handle || p.slug === line.handle || p.id === line.handle
    )
    if (byHandle) return byHandle
  }
  if (line.name) {
    const cleanName = line.name.trim().toLowerCase()
    return products.find((p) => p.name.trim().toLowerCase() === cleanName)
  }
  return undefined
}

export async function deductStockForOrder(params: {
  eventId: string
  orderId: string
  paymentId: string
  items: StockOrderLineInput[]
}): Promise<{
  alreadyProcessed: boolean
  updatedProducts: Array<{ productId: string; handle: string; previousStock: number; updatedStock: number }>
  transactions: StockTransactionItem[]
}> {
  return withStockLock(async () => {
    const existingTxs = await getStockTransactions()
    const duplicate = existingTxs.some(
      (tx) =>
        tx.action === "deduct" &&
        ((params.eventId && tx.eventId === params.eventId) ||
          (params.orderId && tx.orderId === params.orderId) ||
          (params.paymentId && tx.paymentId === params.paymentId))
    )

    if (duplicate) {
      return { alreadyProcessed: true, updatedProducts: [], transactions: [] }
    }

    invalidateProductsCache()
    const products = await getProducts(true)
    const now = new Date().toISOString()
    const transactions: StockTransactionItem[] = []
    const updatedProducts: Array<{
      productId: string
      handle: string
      previousStock: number
      updatedStock: number
    }> = []

    for (const line of params.items) {
      const qty = Math.max(0, Math.floor(Number(line.quantity) || 0))
      if (qty <= 0) continue

      const product = findProductForStockLine(products, line)
      if (!product) continue

      const resolvedPid = product.productId || product.id
      let previousStock = Math.max(0, product.stock ?? (product.inStock ? 100 : 0))
      let updatedStock = Math.max(0, previousStock - qty)
      let clampedZero = previousStock < qty

      let updatedColors = product.colors
      let resolvedColorName = line.colorName || ""
      let updatedColorSpecific = false

      if (Array.isArray(product.colors) && product.colors.length > 0 && (line.colorId || line.colorName)) {
        updatedColors = product.colors.map((c) => {
          const matches =
            (line.colorId && c.id === line.colorId) ||
            (line.colorName && c.name.trim().toLowerCase() === line.colorName.trim().toLowerCase())
          if (!matches) return c
          resolvedColorName = c.name
          if (c.stock != null) {
            updatedColorSpecific = true
            previousStock = Math.max(0, c.stock)
            const nextColorStock = Math.max(0, previousStock - qty)
            clampedZero = previousStock < qty
            updatedStock = nextColorStock
            return { ...c, stock: nextColorStock }
          }
          return c
        })
      }

      // Deduct pack-specific stock if this order line specifies a pack
      let updatedPackOptions = product.packOptions
      let updatedPackSpecific = false
      if (
        Array.isArray(product.packOptions) &&
        product.packOptions.length > 0 &&
        (line.packId || line.packQuantity)
      ) {
        updatedPackOptions = product.packOptions.map((p) => {
          const matches =
            (line.packId && p.id === line.packId) ||
            (line.packQuantity && p.quantity === line.packQuantity)
          if (!matches) return p
          if (p.stock != null) {
            updatedPackSpecific = true
            previousStock = Math.max(0, p.stock)
            const nextPackStock = Math.max(0, previousStock - qty)
            clampedZero = previousStock < qty
            updatedStock = nextPackStock
            return { ...p, stock: nextPackStock }
          }
          return p
        })
      }

      // If colour-specific stock was updated, keep product-level passive stock synced
      // if all colours have stock configured; otherwise only update product.stock when no colour stock.
      let nextProductStock = updatedStock
      if (updatedPackSpecific) {
        nextProductStock = Math.max(0, (product.stock ?? 0) - qty)
      }
      if (updatedColorSpecific && Array.isArray(updatedColors)) {
        const allHaveColorStock = updatedColors.every((c) => c.stock != null)
        if (allHaveColorStock) {
          nextProductStock = updatedColors.reduce((sum, c) => sum + Math.max(0, c.stock ?? 0), 0)
        } else {
          nextProductStock = Math.max(0, (product.stock ?? 0) - qty)
        }
      }

      const updated = await updateProductById(product.id, {
        stock: nextProductStock,
        colors: updatedColors,
        packOptions: updatedPackOptions,
      })

      if (updated) {
        // Keep local snapshot in sync if multiple lines reference the same product with different colours
        product.stock = nextProductStock
        product.inStock = updated.inStock
        product.colors = updatedColors
        product.packOptions = updatedPackOptions
      }

      updatedProducts.push({
        productId: resolvedPid,
        handle: product.handle || product.id,
        previousStock,
        updatedStock,
      })

      transactions.push({
        transactionId: `STK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        eventId: params.eventId,
        orderId: params.orderId,
        paymentId: params.paymentId,
        productId: resolvedPid,
        productName: product.name,
        colorName: resolvedColorName,
        action: "deduct",
        quantity: qty,
        previousStock,
        updatedStock,
        status: clampedZero ? "clamped_zero" : "completed",
        createdAt: now,
      })
    }

    await appendStockTransactions(transactions)
    invalidateProductsCache()

    return {
      alreadyProcessed: false,
      updatedProducts,
      transactions,
    }
  })
}

export async function restoreStockForOrder(params: {
  eventId: string
  orderId?: string
  paymentId?: string
  items?: StockOrderLineInput[]
}): Promise<{
  alreadyProcessed: boolean
  skippedNoDeduction: boolean
  updatedProducts: Array<{ productId: string; handle: string; previousStock: number; updatedStock: number }>
  transactions: StockTransactionItem[]
}> {
  return withStockLock(async () => {
    const existingTxs = await getStockTransactions()

    const alreadyRestored = existingTxs.some(
      (tx) =>
        tx.action === "restore" &&
        ((params.eventId && tx.eventId === params.eventId) ||
          (params.orderId && tx.orderId === params.orderId) ||
          (params.paymentId && tx.paymentId === params.paymentId))
    )

    if (alreadyRestored) {
      return {
        alreadyProcessed: true,
        skippedNoDeduction: false,
        updatedProducts: [],
        transactions: [],
      }
    }

    const priorDeductions = existingTxs.filter(
      (tx) =>
        tx.action === "deduct" &&
        ((params.orderId && tx.orderId === params.orderId) ||
          (params.paymentId && tx.paymentId === params.paymentId))
    )

    if (priorDeductions.length === 0 && (!params.items || params.items.length === 0)) {
      return {
        alreadyProcessed: false,
        skippedNoDeduction: true,
        updatedProducts: [],
        transactions: [],
      }
    }

    const targetLines: StockOrderLineInput[] =
      params.items && params.items.length > 0
        ? params.items
        : priorDeductions.map((d) => ({
            productId: d.productId,
            name: d.productName,
            quantity: d.quantity,
            colorName: d.colorName,
          }))

    invalidateProductsCache()
    const products = await getProducts(true)
    const now = new Date().toISOString()
    const transactions: StockTransactionItem[] = []
    const updatedProducts: Array<{
      productId: string
      handle: string
      previousStock: number
      updatedStock: number
    }> = []

    const resolvedOrderId = params.orderId || priorDeductions[0]?.orderId || ""
    const resolvedPaymentId = params.paymentId || priorDeductions[0]?.paymentId || ""

    for (const line of targetLines) {
      const qty = Math.max(0, Math.floor(Number(line.quantity) || 0))
      if (qty <= 0) continue

      const product = findProductForStockLine(products, line)
      if (!product) continue

      const resolvedPid = product.productId || product.id
      let previousStock = Math.max(0, product.stock ?? 0)
      let updatedStock = previousStock + qty

      let updatedColors = product.colors
      let resolvedColorName = line.colorName || ""
      let updatedColorSpecific = false

      if (Array.isArray(product.colors) && product.colors.length > 0 && (line.colorId || line.colorName)) {
        updatedColors = product.colors.map((c) => {
          const matches =
            (line.colorId && c.id === line.colorId) ||
            (line.colorName && c.name.trim().toLowerCase() === line.colorName.trim().toLowerCase())
          if (!matches) return c
          resolvedColorName = c.name
          if (c.stock != null) {
            updatedColorSpecific = true
            previousStock = Math.max(0, c.stock)
            updatedStock = previousStock + qty
            return { ...c, stock: updatedStock }
          }
          return c
        })
      }

      let nextProductStock = updatedStock
      if (updatedColorSpecific && Array.isArray(updatedColors)) {
        const allHaveColorStock = updatedColors.every((c) => c.stock != null)
        if (allHaveColorStock) {
          nextProductStock = updatedColors.reduce((sum, c) => sum + Math.max(0, c.stock ?? 0), 0)
        } else {
          nextProductStock = Math.max(0, (product.stock ?? 0) + qty)
        }
      }

      const updated = await updateProductById(product.id, {
        stock: nextProductStock,
        colors: updatedColors,
      })

      if (updated) {
        product.stock = nextProductStock
        product.inStock = updated.inStock
        product.colors = updatedColors
      }

      updatedProducts.push({
        productId: resolvedPid,
        handle: product.handle || product.id,
        previousStock,
        updatedStock,
      })

      transactions.push({
        transactionId: `STK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        eventId: params.eventId,
        orderId: resolvedOrderId,
        paymentId: resolvedPaymentId,
        productId: resolvedPid,
        productName: product.name,
        colorName: resolvedColorName,
        action: "restore",
        quantity: qty,
        previousStock,
        updatedStock,
        status: "completed",
        createdAt: now,
      })
    }

    await appendStockTransactions(transactions)
    invalidateProductsCache()

    return {
      alreadyProcessed: false,
      skippedNoDeduction: false,
      updatedProducts,
      transactions,
    }
  })
}

export async function updateOrderStatusByPaymentId(
  paymentId: string,
  paymentStatus: string,
  orderStatus: string
): Promise<boolean> {
  if (!isSheetsConfigured() || !paymentId) return false
  try {
    const orders = await getAllOrders()
    const match = orders.find(
      (o) => o.transactionId === paymentId || (o.comments && o.comments.includes(paymentId))
    )
    if (!match || !match.rowIndex) return false

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const now = new Date().toISOString()

    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Orders!N${match.rowIndex}:O${match.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[paymentStatus, orderStatus]],
      },
    })
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Orders!R${match.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[now]],
      },
    })
    invalidateOrdersCache()
    return true
  } catch (err) {
    console.error("Failed to update order status by paymentId:", err)
    return false
  }
}

// ── Return Requests & CLASPO Wallet ───────────────────────────────────────────
export type ReturnStatus =
  | "Requested"
  | "Approved"
  | "Return Received"
  | "Wallet Credited"
  | "Rejected"

export type ReturnRequestType = "Return" | "Cancellation"

export interface ReturnRequestRecord {
  rowIndex?: number
  returnId: string
  orderId: string
  customerId: string
  productId: string
  packId: string
  returnQuantity: number
  returnReason: string
  returnDescription: string
  supportingImages: string[]
  requestedAmount: number
  approvedAmount: number
  returnStatus: ReturnStatus
  managerRemarks: string
  createdAt: string
  updatedAt: string
  requestType?: ReturnRequestType
}

export interface CustomerWalletRecord {
  rowIndex?: number
  customerId: string
  availableBalance: number
  updatedAt: string
}

export interface WalletTransactionRecord {
  rowIndex?: number
  transactionId: string
  customerId: string
  transactionType: "Credit" | "Debit"
  amount: number
  referenceId: string
  orderId: string
  description: string
  createdAt: string
}

let walletLockChain: Promise<void> = Promise.resolve()
async function withWalletLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = walletLockChain
  walletLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

let returnLockChain: Promise<void> = Promise.resolve()
async function withReturnLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = returnLockChain
  returnLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

function roundCurrency(n: number): number {
  return Math.max(0, Math.round((Number(n) || 0) * 100) / 100)
}

export async function getWalletTransactions(customerId?: string): Promise<WalletTransactionRecord[]> {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "WalletTransactions!A2:H",
    })

    const rows = res.data.values ?? []
    const normCid = customerId ? customerId.trim().toLowerCase() : null
    const list = rows
      .map((r, idx): WalletTransactionRecord | null => {
        if (!r[0]) return null
        return {
          rowIndex: idx + 2,
          transactionId: r[0] ?? "",
          customerId: r[1] ?? "",
          transactionType: r[2] === "Debit" ? "Debit" : "Credit",
          amount: roundCurrency(Number(r[3]) || 0),
          referenceId: r[4] ?? "",
          orderId: r[5] ?? "",
          description: r[6] ?? "",
          createdAt: r[7] ?? "",
        }
      })
      .filter((x): x is WalletTransactionRecord => Boolean(x))

    const filtered = normCid
      ? list.filter((tx) => tx.customerId.trim().toLowerCase() === normCid)
      : list

    return filtered.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
  } catch (err) {
    console.error("Failed to read WalletTransactions:", err)
    return []
  }
}

async function getCustomerWalletRow(customerId: string): Promise<CustomerWalletRecord | null> {
  if (!isSheetsConfigured()) return null
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "CustomerWallet!A2:C",
  })

  const rows = res.data.values ?? []
  const norm = customerId.trim().toLowerCase()
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if ((r[0] ?? "").trim().toLowerCase() === norm) {
      return {
        rowIndex: i + 2,
        customerId: r[0] ?? customerId,
        availableBalance: roundCurrency(Number(r[1]) || 0),
        updatedAt: r[2] ?? "",
      }
    }
  }
  return null
}

async function upsertCustomerWalletBalance(customerId: string, balance: number): Promise<void> {
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toISOString()
  const cleanBalance = roundCurrency(balance)

  const existing = await getCustomerWalletRow(customerId)
  if (existing?.rowIndex) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `CustomerWallet!A${existing.rowIndex}:C${existing.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[existing.customerId, cleanBalance, now]],
      },
    })
  } else {
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "CustomerWallet!A:C",
      valueInputOption: "RAW",
      requestBody: {
        values: [[customerId, cleanBalance, now]],
      },
    })
  }
}

function computeBalanceFromTransactions(txs: WalletTransactionRecord[]): {
  availableBalance: number
  totalCredits: number
  totalDebits: number
} {
  let credits = 0
  let debits = 0
  for (const tx of txs) {
    if (tx.transactionType === "Credit") credits += tx.amount
    else if (tx.transactionType === "Debit") debits += tx.amount
  }
  const totalCredits = roundCurrency(credits)
  const totalDebits = roundCurrency(debits)
  const availableBalance = roundCurrency(Math.max(0, totalCredits - totalDebits))
  return { availableBalance, totalCredits, totalDebits }
}

export async function getCustomerWalletSummary(customerId: string): Promise<{
  customerId: string
  availableBalance: number
  totalCredits: number
  totalDebits: number
  transactions: WalletTransactionRecord[]
}> {
  const transactions = await getWalletTransactions(customerId)
  const { availableBalance, totalCredits, totalDebits } = computeBalanceFromTransactions(transactions)
  return {
    customerId,
    availableBalance,
    totalCredits,
    totalDebits,
    transactions,
  }
}

export async function creditCustomerWallet(params: {
  customerId: string
  amount: number
  referenceId: string
  orderId: string
  description: string
  idempotencyKey?: string
}): Promise<{
  alreadyProcessed: boolean
  transaction: WalletTransactionRecord
  availableBalance: number
}> {
  const creditAmount = roundCurrency(params.amount)
  if (creditAmount <= 0) {
    throw new Error("Credit amount must be greater than zero.")
  }

  return withWalletLock(async () => {
    await ensureAllSheetsInitialized()
    const allTxs = await getWalletTransactions()
    const normCid = params.customerId.trim().toLowerCase()
    const existingTxs = allTxs.filter(
      (tx) => tx.customerId.trim().toLowerCase() === normCid
    )
    const duplicate = allTxs.find(
      (tx) =>
        tx.transactionType === "Credit" &&
        ((params.referenceId && tx.referenceId === params.referenceId) ||
          (params.idempotencyKey && tx.transactionId === params.idempotencyKey))
    )
    if (duplicate) {
      const { availableBalance } = computeBalanceFromTransactions(existingTxs)
      return { alreadyProcessed: true, transaction: duplicate, availableBalance }
    }

    const now = new Date().toISOString()
    const transaction: WalletTransactionRecord = {
      transactionId:
        params.idempotencyKey || `WTX-CR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      customerId: params.customerId,
      transactionType: "Credit",
      amount: creditAmount,
      referenceId: params.referenceId,
      orderId: params.orderId,
      description: params.description,
      createdAt: now,
    }

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "WalletTransactions!A:H",
      valueInputOption: "RAW",
      requestBody: {
        values: [[
          transaction.transactionId,
          transaction.customerId,
          transaction.transactionType,
          transaction.amount,
          transaction.referenceId,
          transaction.orderId,
          transaction.description,
          transaction.createdAt,
        ]],
      },
    })

    const nextTxs = [transaction, ...existingTxs]
    const { availableBalance } = computeBalanceFromTransactions(nextTxs)
    await upsertCustomerWalletBalance(params.customerId, availableBalance)

    return { alreadyProcessed: false, transaction, availableBalance }
  })
}

export async function debitCustomerWallet(params: {
  customerId: string
  amount: number
  referenceId: string
  orderId: string
  description: string
  idempotencyKey?: string
}): Promise<{
  alreadyProcessed: boolean
  transaction: WalletTransactionRecord
  availableBalance: number
}> {
  const debitAmount = roundCurrency(params.amount)
  if (debitAmount <= 0) {
    throw new Error("Debit amount must be greater than zero.")
  }

  return withWalletLock(async () => {
    await ensureAllSheetsInitialized()
    const existingTxs = await getWalletTransactions(params.customerId)
    const duplicate = existingTxs.find(
      (tx) =>
        tx.transactionType === "Debit" &&
        ((params.referenceId && tx.referenceId === params.referenceId) ||
          (params.idempotencyKey && tx.transactionId === params.idempotencyKey))
    )
    if (duplicate) {
      const { availableBalance } = computeBalanceFromTransactions(existingTxs)
      return { alreadyProcessed: true, transaction: duplicate, availableBalance }
    }

    const { availableBalance: currentBalance } = computeBalanceFromTransactions(existingTxs)
    if (debitAmount > currentBalance + 0.001) {
      throw new Error(`Insufficient CLASPO Wallet balance. Available: ₹${currentBalance.toFixed(2)}`)
    }

    const now = new Date().toISOString()
    const transaction: WalletTransactionRecord = {
      transactionId:
        params.idempotencyKey || `WTX-DB-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      customerId: params.customerId,
      transactionType: "Debit",
      amount: debitAmount,
      referenceId: params.referenceId,
      orderId: params.orderId,
      description: params.description,
      createdAt: now,
    }

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "WalletTransactions!A:H",
      valueInputOption: "RAW",
      requestBody: {
        values: [[
          transaction.transactionId,
          transaction.customerId,
          transaction.transactionType,
          transaction.amount,
          transaction.referenceId,
          transaction.orderId,
          transaction.description,
          transaction.createdAt,
        ]],
      },
    })

    const nextTxs = [transaction, ...existingTxs]
    const { availableBalance } = computeBalanceFromTransactions(nextTxs)
    await upsertCustomerWalletBalance(params.customerId, availableBalance)

    return { alreadyProcessed: false, transaction, availableBalance }
  })
}

export async function getReturnRequests(filters?: {
  customerId?: string
  orderId?: string
}): Promise<ReturnRequestRecord[]> {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "ReturnRequests!A2:P",
    })

    const rows = res.data.values ?? []
    const parsed = rows
      .map((r, idx): ReturnRequestRecord | null => {
        if (!r[0]) return null
        let imgs: string[] = []
        try {
          if (r[8]) {
            const j = JSON.parse(r[8])
            if (Array.isArray(j)) imgs = j.map(String).filter(Boolean)
          }
        } catch {}
        return {
          rowIndex: idx + 2,
          returnId: r[0] ?? "",
          orderId: r[1] ?? "",
          customerId: r[2] ?? "",
          productId: r[3] ?? "",
          packId: r[4] ?? "",
          returnQuantity: Math.max(1, Math.floor(Number(r[5]) || 1)),
          returnReason: r[6] ?? "",
          returnDescription: r[7] ?? "",
          supportingImages: imgs,
          requestedAmount: roundCurrency(Number(r[9]) || 0),
          approvedAmount: roundCurrency(Number(r[10]) || 0),
          returnStatus: (r[11] as ReturnStatus) || "Requested",
          managerRemarks: r[12] ?? "",
          createdAt: r[13] ?? "",
          updatedAt: r[14] ?? "",
          requestType: String(r[15] ?? "").trim() === "Cancellation" ? "Cancellation" : "Return",
        }
      })
      .filter((x): x is ReturnRequestRecord => Boolean(x))

    return parsed
      .filter((item) => {
        if (filters?.customerId && item.customerId.trim().toLowerCase() !== filters.customerId.trim().toLowerCase()) {
          return false
        }
        if (filters?.orderId && item.orderId.trim() !== filters.orderId.trim()) {
          return false
        }
        return true
      })
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
  } catch (err) {
    console.error("Failed to read ReturnRequests:", err)
    return []
  }
}

export async function getReturnRequestById(returnId: string): Promise<ReturnRequestRecord | null> {
  const all = await getReturnRequests()
  return all.find((r) => r.returnId === returnId) ?? null
}

export async function createReturnRequest(params: {
  orderId: string
  customerId: string
  productId: string
  packId: string
  returnQuantity: number
  returnReason: string
  returnDescription: string
  supportingImages: string[]
  requestedAmount: number
  requestType?: ReturnRequestType
}): Promise<ReturnRequestRecord> {
  return withReturnLock(async () => {
    await ensureAllSheetsInitialized()
    const existing = await getReturnRequests({ orderId: params.orderId })
    const requestType: ReturnRequestType =
      params.requestType === "Cancellation" ? "Cancellation" : "Return"

    const hasExistingOrderReturn = existing.some((r) => r.returnStatus !== "Rejected")
    if (hasExistingOrderReturn) {
      throw new Error(
        requestType === "Cancellation"
          ? "A cancellation request already exists for this order."
          : "A return request already exists for this order."
      )
    }

    const now = new Date().toISOString()
    const prefix = requestType === "Cancellation" ? "CXL" : "RET"
    const record: ReturnRequestRecord = {
      returnId: `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      orderId: params.orderId,
      customerId: params.customerId,
      productId: params.productId,
      packId: params.packId,
      returnQuantity: params.returnQuantity,
      returnReason: params.returnReason,
      returnDescription: params.returnDescription,
      supportingImages: params.supportingImages,
      requestedAmount: roundCurrency(params.requestedAmount),
      approvedAmount: 0,
      returnStatus: "Requested",
      managerRemarks: "",
      createdAt: now,
      updatedAt: now,
      requestType,
    }

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "ReturnRequests!A:P",
      valueInputOption: "RAW",
      requestBody: {
        values: [[
          record.returnId,
          record.orderId,
          record.customerId,
          record.productId,
          record.packId,
          record.returnQuantity,
          record.returnReason,
          record.returnDescription,
          JSON.stringify(record.supportingImages),
          record.requestedAmount,
          record.approvedAmount,
          record.returnStatus,
          record.managerRemarks,
          record.createdAt,
          record.updatedAt,
          record.requestType,
        ]],
      },
    })

    return record
  })
}

const VALID_RETURN_TRANSITIONS: Record<ReturnStatus, ReturnStatus[]> = {
  Requested: ["Approved", "Rejected"],
  Approved: ["Return Received", "Rejected"],
  "Return Received": ["Wallet Credited", "Rejected"],
  "Wallet Credited": [],
  Rejected: [],
}

export async function updateReturnRequestStatus(params: {
  returnId: string
  nextStatus: ReturnStatus
  managerRemarks?: string
  approvedAmount?: number
}): Promise<{
  record: ReturnRequestRecord
  walletCredited?: { transactionId: string; availableBalance: number; alreadyProcessed: boolean }
}> {
  return withReturnLock(async () => {
    await ensureAllSheetsInitialized()
    const current = await getReturnRequestById(params.returnId)
    if (!current || !current.rowIndex) {
      throw new Error("Return request not found.")
    }

    const isCancellation = current.requestType === "Cancellation"
    const allowed =
      isCancellation && current.returnStatus === "Approved"
        ? (["Return Received", "Wallet Credited", "Rejected"] as ReturnStatus[])
        : VALID_RETURN_TRANSITIONS[current.returnStatus] ?? []
    if (!allowed.includes(params.nextStatus)) {
      throw new Error(
        `Invalid ${isCancellation ? "cancellation" : "return"} status transition from "${current.returnStatus}" to "${params.nextStatus}".`
      )
    }

    if (params.nextStatus === "Rejected" && !(params.managerRemarks || "").trim()) {
      throw new Error("A rejection reason is required.")
    }

    let resolvedApprovedAmount =
      params.nextStatus === "Wallet Credited"
        ? roundCurrency(
            params.approvedAmount != null && params.approvedAmount > 0
              ? Math.min(params.approvedAmount, current.requestedAmount)
              : current.approvedAmount > 0
              ? current.approvedAmount
              : current.requestedAmount
          )
        : params.nextStatus === "Approved" && params.approvedAmount != null && params.approvedAmount > 0
        ? roundCurrency(Math.min(params.approvedAmount, current.requestedAmount))
        : current.approvedAmount

    let walletCredited: { transactionId: string; availableBalance: number; alreadyProcessed: boolean } | undefined
    if (params.nextStatus === "Wallet Credited") {
      const [allOrders, allWalletTxs] = await Promise.all([
        getAllOrders(),
        getWalletTransactions(),
      ])
      const targetOrder = allOrders.find((o) => o.orderId === current.orderId)
      const orderWalletDebits = allWalletTxs.filter(
        (tx) => tx.transactionType === "Debit" && tx.orderId === current.orderId
      )
      const walletDebitedFromTx = orderWalletDebits.reduce((sum, tx) => sum + tx.amount, 0)

      if (targetOrder) {
        const maxEligibleRefund = calculateEligibleRefundAmount({
          order: targetOrder,
          requestType: current.requestType === "Cancellation" ? "Cancellation" : "Return",
          walletDebitedFromTx,
        })
        if (maxEligibleRefund > 0) {
          resolvedApprovedAmount = roundCurrency(
            Math.min(resolvedApprovedAmount, maxEligibleRefund)
          )
        }
      }

      if (!isCancellation && resolvedApprovedAmount <= 0) {
        throw new Error("Approved return amount must be greater than zero before crediting wallet.")
      }
      if (resolvedApprovedAmount > 0) {
        const walletCustomerId =
          orderWalletDebits[0]?.customerId ||
          targetOrder?.userId ||
          current.customerId ||
          targetOrder?.email?.toLowerCase() ||
          current.customerId

        const creditRes = await creditCustomerWallet({
          customerId: walletCustomerId,
          amount: resolvedApprovedAmount,
          referenceId: current.returnId,
          orderId: current.orderId,
          description: isCancellation
            ? `Cancellation refund for ${current.returnId} (Order ${current.orderId})`
            : `Return credit for ${current.returnId} (Order ${current.orderId})`,
          idempotencyKey: `${isCancellation ? "WTX-CXL" : "WTX-RET"}-${current.returnId}`,
        })
        walletCredited = {
          transactionId: creditRes.transaction.transactionId,
          availableBalance: creditRes.availableBalance,
          alreadyProcessed: creditRes.alreadyProcessed,
        }
      }
    }

    const now = new Date().toISOString()
    const nextRemarks =
      params.managerRemarks !== undefined ? params.managerRemarks.trim() : current.managerRemarks

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `ReturnRequests!K${current.rowIndex}:O${current.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[
          resolvedApprovedAmount,
          params.nextStatus,
          nextRemarks,
          current.createdAt,
          now,
        ]],
      },
    })

    // Mark original order as "Order Returned" or "Cancelled" once completed
    if (params.nextStatus === "Wallet Credited") {
      try {
        invalidateOrdersCache()
        const allOrders = await getAllOrders()
        const targetOrder = allOrders.find((o) => o.orderId === current.orderId)
        if (targetOrder?.rowIndex) {
          const prevStatus = targetOrder.orderStatus || targetOrder.status || "Collected by Customer"
          const targetOrderStatus = isCancellation ? "Cancelled" : "Order Returned"
          const batchData: Array<{ range: string; values: (string | number)[][] }> = [
            { range: `Orders!O${targetOrder.rowIndex}`, values: [[targetOrderStatus]] },
            { range: `Orders!R${targetOrder.rowIndex}`, values: [[now]] },
          ]
          if (isCancellation) {
            batchData.push({
              range: `Orders!AT${targetOrder.rowIndex}:AV${targetOrder.rowIndex}`,
              values: [["Cancelled", current.returnReason || "Cancelled via customer request", now]],
            })
          }
          await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: {
              valueInputOption: "RAW",
              data: batchData,
            },
          })
          invalidateOrdersCache()
          await appendOrderStatusHistory({
            historyId: `HST-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            orderId: targetOrder.orderId,
            previousStatus: prevStatus,
            newStatus: targetOrderStatus,
            changedAt: now,
            changedBy: "Product Management Portal",
            remarks: isCancellation
              ? `Order cancellation completed (${current.returnId})${resolvedApprovedAmount > 0 ? `; ₹${resolvedApprovedAmount} credited to CLASPO Wallet.` : "."}`
              : `Full order return completed (${current.returnId}); ₹${resolvedApprovedAmount} credited to CLASPO Wallet.`,
          }).catch(() => {})
          if (isCancellation) {
            await createPmNotification({
              idempotencyKey: `NTF-CXL-DONE-${targetOrder.orderId}`,
              type: "ORDER_CANCELLED",
              title: "Order Cancelled",
              message: `Order ${targetOrder.orderId} (${targetOrder.customerName || "Customer"}) has been cancelled.${resolvedApprovedAmount > 0 ? ` ₹${resolvedApprovedAmount} credited to CLASPO Wallet.` : ""}`,
              orderId: targetOrder.orderId,
              customerName: targetOrder.customerName || "Customer",
              createdAt: now,
            }).catch(() => {})
          }
        }
      } catch (orderUpdateErr) {
        console.error("Failed to update order status:", orderUpdateErr)
      }
    }

    return {
      record: {
        ...current,
        approvedAmount: resolvedApprovedAmount,
        returnStatus: params.nextStatus,
        managerRemarks: nextRemarks,
        updatedAt: now,
      },
      walletCredited,
    }
  })
}

// ── Delhivery One Shipment Booking & Tracking Persistence ─────────────────────
let bookingLockChain: Promise<void> = Promise.resolve()
export async function withBookingLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = bookingLockChain
  bookingLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

export async function getShipmentEvents(orderId?: string): Promise<ShipmentEventRecord[]> {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "ShipmentEvents!A2:J",
    })

    const rows = res.data.values ?? []
    const parsed = rows
      .map((r, idx): ShipmentEventRecord | null => {
        if (!r[0]) return null
        return {
          rowIndex: idx + 2,
          eventId: r[0] ?? "",
          orderId: r[1] ?? "",
          awbNumber: r[2] ?? "",
          eventStatus: r[3] ?? "",
          eventType: r[4] ?? "",
          eventLocation: r[5] ?? "",
          instructions: r[6] ?? "",
          eventTimestamp: r[7] ?? "",
          source: r[8] ?? "",
          createdAt: r[9] ?? "",
        }
      })
      .filter((x): x is ShipmentEventRecord => Boolean(x))

    return orderId ? parsed.filter((e) => e.orderId === orderId) : parsed
  } catch (err) {
    console.error("Failed to read ShipmentEvents:", err)
    return []
  }
}

const ALLOWED_SHIPMENT_EVENT_SOURCE = "info@claspo.store"

export function isAllowedShipmentEventSource(source?: string | null): boolean {
  return (source ?? "").trim().toLowerCase() === ALLOWED_SHIPMENT_EVENT_SOURCE
}

export async function appendShipmentEvent(event: Omit<ShipmentEventRecord, "rowIndex" | "createdAt">): Promise<void> {
  if (!isAllowedShipmentEventSource(event.source)) return
  if (!isSheetsConfigured()) return
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const now = new Date().toISOString()

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "ShipmentEvents!A:J",
      valueInputOption: "RAW",
      requestBody: {
        values: [[
          event.eventId,
          event.orderId,
          event.awbNumber,
          event.eventStatus,
          event.eventType,
          event.eventLocation,
          event.instructions,
          event.eventTimestamp,
          ALLOWED_SHIPMENT_EVENT_SOURCE,
          now,
        ]],
      },
    })
  } catch (err) {
    console.error("Failed to append ShipmentEvent:", err)
  }
}

export async function saveOrderShipmentBooking(params: {
  orderId: string
  shipmentId: string
  awbNumber: string
  courierName: string
  trackingUrl: string
  bookingDate: string
  changedBy: string
}): Promise<Order | null> {
  await ensureAllSheetsInitialized()
  invalidateOrdersCache()
  const orders = await getAllOrders()
  const match = orders.find((o) => o.orderId === params.orderId)
  if (!match || !match.rowIndex) return null

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toISOString()

  const previousAwb = (match.awbNumber || "").trim()
  const bookingInstruction = previousAwb && previousAwb !== params.awbNumber
    ? `New shipment booked via Delhivery One (AWB: ${params.awbNumber}; Previous AWB: ${previousAwb})`
    : `Shipment booked via Delhivery One (AWB: ${params.awbNumber})`

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "RAW",
      data: [
        {
          range: `Orders!AH${match.rowIndex}:AS${match.rowIndex}`,
          values: [[
            params.shipmentId,
            params.awbNumber,
            params.courierName,
            "Awaiting Pickup",
            "Booked",
            params.bookingDate,
            match.pickupDate || "",
            match.deliveryDate || "",
            "Shipment booked with Delhivery",
            now,
            params.trackingUrl,
            "", // clear previous bookingError
          ]],
        },
        {
          range: `Orders!AT${match.rowIndex}`,
          values: [[""]], // reset active cancellationStatus for new shipment
        },
        {
          range: `Orders!R${match.rowIndex}`,
          values: [[now]],
        },
      ],
    },
  })

  await appendShipmentEvent({
    eventId: `SHP-BOOK-${params.orderId}-${Date.now()}`,
    orderId: params.orderId,
    awbNumber: params.awbNumber,
    eventStatus: "Awaiting Pickup",
    eventType: "BOOKED",
    eventLocation: "",
    instructions: bookingInstruction,
    eventTimestamp: params.bookingDate,
    source: params.changedBy,
  })

  invalidateOrdersCache()
  const refreshed = await getAllOrders()
  return refreshed.find((o) => o.orderId === params.orderId) ?? null
}

export async function saveOrderBookingFailure(params: {
  orderId: string
  errorMessage: string
  changedBy?: string
}): Promise<void> {
  await ensureAllSheetsInitialized()
  invalidateOrdersCache()
  const orders = await getAllOrders()
  const match = orders.find((o) => o.orderId === params.orderId)
  if (!match || !match.rowIndex) return

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toISOString()

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "RAW",
      data: [
        { range: `Orders!AL${match.rowIndex}`, values: [["Failed"]] },
        { range: `Orders!AS${match.rowIndex}`, values: [[params.errorMessage.slice(0, 500)]] },
        { range: `Orders!R${match.rowIndex}`, values: [[now]] },
      ],
    },
  })

  await appendShipmentEvent({
    eventId: `SHP-FAIL-${params.orderId}-${Date.now()}`,
    orderId: params.orderId,
    awbNumber: match.awbNumber || "",
    eventStatus: "Booking Failed",
    eventType: "BOOKING_ERROR",
    eventLocation: "",
    instructions: params.errorMessage.slice(0, 500),
    eventTimestamp: now,
    source: params.changedBy || "Delhivery One",
  })

  invalidateOrdersCache()
}

export async function applyDelhiveryTrackingEvent(params: {
  awbNumber: string
  shipmentStatus: string
  eventType: string
  eventLocation?: string
  instructions?: string
  eventTimestamp?: string
  isPickedUp: boolean
  isDelivered: boolean
  isException: boolean
  isCancelled?: boolean
  isRto?: boolean
  source: "webhook" | "cron" | "manual"
  initiatorEmail?: string
}): Promise<{
  matched: boolean
  orderId?: string
  previousOrderStatus?: string
  newOrderStatus?: string
  duplicateEvent?: boolean
}> {
  return withBookingLock(async () => {
    await ensureAllSheetsInitialized()
    invalidateOrdersCache()
    const orders = await getAllOrders()
    const match = orders.find(
      (o) => (o.awbNumber || "").trim() === params.awbNumber.trim()
    )
    if (!match || !match.rowIndex) {
      return { matched: false }
    }

    const eventTs = params.eventTimestamp || new Date().toISOString()
    const eventSummary = [params.shipmentStatus, params.eventLocation, params.instructions]
      .filter(Boolean)
      .join(" — ")

    // Idempotency: check if identical event already recorded
    const existingEvents = await getShipmentEvents(match.orderId)
    const isDuplicate = existingEvents.some(
      (e) =>
        e.awbNumber === params.awbNumber.trim() &&
        e.eventStatus === params.shipmentStatus &&
        e.eventTimestamp === eventTs
    )
    if (isDuplicate) {
      return {
        matched: true,
        orderId: match.orderId,
        previousOrderStatus: match.orderStatus,
        newOrderStatus: match.orderStatus,
        duplicateEvent: true,
      }
    }

    const now = new Date().toISOString()
    const currentOrderStatus = match.orderStatus || "Ready to Ship"
    let nextOrderStatus = currentOrderStatus

    // Final states must never regress
    const isFinalOrderState =
      currentOrderStatus === "Collected by Customer" ||
      currentOrderStatus === "Delivered" ||
      currentOrderStatus === "Order Returned" ||
      currentOrderStatus === "Rejected" ||
      currentOrderStatus === "Cancelled"

    const isCancelledBeforePickup = Boolean(
      params.isCancelled &&
      !params.isRto &&
      !match.pickupDate &&
      currentOrderStatus === "Ready to Ship"
    )

    if (!isFinalOrderState) {
      if (isCancelledBeforePickup) {
        nextOrderStatus = "Packing"
      } else if (params.isDelivered && !params.isException) {
        nextOrderStatus = "Collected by Customer"
      } else if (
        params.isPickedUp &&
        !params.isException &&
        (currentOrderStatus === "Ready to Ship" || currentOrderStatus === "Packing" || currentOrderStatus === "Accepted")
      ) {
        nextOrderStatus = "Shipping"
      }
    }

    const nextPickupDate =
      match.pickupDate || (params.isPickedUp ? eventTs : "")
    const nextDeliveryDate =
      match.deliveryDate || (params.isDelivered && !params.isException ? eventTs : "")

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const batchData: Array<{ range: string; values: string[][] }> = [
      {
        range: `Orders!AK${match.rowIndex}`,
        values: [[params.shipmentStatus]],
      },
      {
        range: `Orders!AN${match.rowIndex}:AQ${match.rowIndex}`,
        values: [[nextPickupDate, nextDeliveryDate, eventSummary, now]],
      },
      {
        range: `Orders!R${match.rowIndex}`,
        values: [[now]],
      },
    ]

    if (isCancelledBeforePickup) {
      batchData.push({ range: `Orders!AL${match.rowIndex}`, values: [["Cancelled"]] })
      batchData.push({
        range: `Orders!AT${match.rowIndex}:AV${match.rowIndex}`,
        values: [["Cancelled", params.instructions || "Cancelled via Delhivery", eventTs]],
      })
    } else if (params.isRto) {
      batchData.push({ range: `Orders!AT${match.rowIndex}`, values: [["RTO Requested"]] })
    }

    if (nextOrderStatus !== currentOrderStatus) {
      batchData.push({ range: `Orders!O${match.rowIndex}`, values: [[nextOrderStatus]] })
      batchData.push({
        range: `Orders!Z${match.rowIndex}:AA${match.rowIndex}`,
        values: [[now, `Delhivery (${params.source})`]],
      })
      if (nextOrderStatus === "Shipping" && !match.shippingAt) {
        batchData.push({ range: `Orders!X${match.rowIndex}`, values: [[nextPickupDate || now]] })
      } else if (nextOrderStatus === "Collected by Customer" && !match.collectedAt) {
        batchData.push({ range: `Orders!Y${match.rowIndex}`, values: [[nextDeliveryDate || now]] })
      }
    }

    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data: batchData,
      },
    })

    const eventSource = params.initiatorEmail?.trim() || `delhivery_${params.source}`

    await appendShipmentEvent({
      eventId: `SHP-TRK-${match.orderId}-${Date.now()}`,
      orderId: match.orderId,
      awbNumber: params.awbNumber.trim(),
      eventStatus: params.shipmentStatus,
      eventType: params.eventType,
      eventLocation: params.eventLocation || "",
      instructions: params.instructions || "",
      eventTimestamp: eventTs,
      source: eventSource,
    })

    if (nextOrderStatus !== currentOrderStatus) {
      await appendOrderStatusHistory({
        historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        orderId: match.orderId,
        previousStatus: currentOrderStatus,
        newStatus: nextOrderStatus,
        changedAt: now,
        changedBy: `Delhivery (${params.source})`,
        remarks: eventSummary || `Delhivery status: ${params.shipmentStatus}`,
      }).catch(() => {})
    }

    invalidateOrdersCache()
    return {
      matched: true,
      orderId: match.orderId,
      previousOrderStatus: currentOrderStatus,
      newOrderStatus: nextOrderStatus,
      duplicateEvent: false,
    }
  })
}

export async function saveOrderShipmentCancellation(params: {
  orderId: string
  awbNumber: string
  shipmentStatus: string
  cancellationReason: string
  changedBy: string
  confirmedCancelled: boolean
  isRto?: boolean
  apiMessage?: string
}): Promise<{ alreadyCancelled?: boolean; order: Order | null }> {
  return withBookingLock(async () => {
    await ensureAllSheetsInitialized()
    invalidateOrdersCache()
    const orders = await getAllOrders()
    const match = orders.find((o) => o.orderId === params.orderId)
    if (!match || !match.rowIndex) {
      return { order: null }
    }

    if (match.cancellationStatus === "Cancelled" || match.bookingStatus === "Cancelled") {
      return { alreadyCancelled: true, order: match }
    }

    const now = new Date().toISOString()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    if (!params.confirmedCancelled) {
      // Delhivery rejected cancellation: keep existing orderStatus and shipmentStatus intact
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: "RAW",
          data: [
            { range: `Orders!AT${match.rowIndex}`, values: [["Rejected"]] },
            { range: `Orders!R${match.rowIndex}`, values: [[now]] },
          ],
        },
      })

      await appendShipmentEvent({
        eventId: `SHP-CXL-REJ-${match.orderId}-${Date.now()}`,
        orderId: match.orderId,
        awbNumber: params.awbNumber,
        eventStatus: match.shipmentStatus || "Active",
        eventType: "CANCELLATION_REJECTED",
        eventLocation: "",
        instructions: params.apiMessage || "Delhivery rejected shipment cancellation.",
        eventTimestamp: now,
        source: params.changedBy,
      })

      invalidateOrdersCache()
      const refreshed = await getAllOrders()
      return { order: refreshed.find((o) => o.orderId === params.orderId) ?? match }
    }

    const prevStatus = match.orderStatus || "Ready to Ship"
    const isPickedUpOrRto = Boolean(params.isRto || match.pickupDate)
    const nextOrderStatus = isPickedUpOrRto ? prevStatus : "Packing"
    const nextBookingStatus = isPickedUpOrRto ? match.bookingStatus || "Booked" : "Cancelled"
    const nextCancelStatus = isPickedUpOrRto ? "RTO Requested" : "Cancelled"
    const eventDesc = isPickedUpOrRto
      ? `RTO / cancellation requested via Delhivery (AWB: ${params.awbNumber}). Reason: ${params.cancellationReason}`
      : `Shipment cancelled before pickup (AWB: ${params.awbNumber}); order returned to Packing. Reason: ${params.cancellationReason}`

    const batchData: Array<{ range: string; values: (string | number)[][] }> = [
      { range: `Orders!AK${match.rowIndex}`, values: [[params.shipmentStatus]] },
      { range: `Orders!AL${match.rowIndex}`, values: [[nextBookingStatus]] },
      { range: `Orders!AP${match.rowIndex}:AQ${match.rowIndex}`, values: [[eventDesc, now]] },
      {
        range: `Orders!AT${match.rowIndex}:AV${match.rowIndex}`,
        values: [[nextCancelStatus, params.cancellationReason, now]],
      },
      { range: `Orders!R${match.rowIndex}`, values: [[now]] },
    ]

    if (nextOrderStatus !== prevStatus) {
      batchData.push({ range: `Orders!O${match.rowIndex}`, values: [[nextOrderStatus]] })
      batchData.push({
        range: `Orders!Z${match.rowIndex}:AA${match.rowIndex}`,
        values: [[now, params.changedBy]],
      })
    }

    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data: batchData,
      },
    })

    await appendShipmentEvent({
      eventId: `SHP-CXL-${match.orderId}-${Date.now()}`,
      orderId: match.orderId,
      awbNumber: params.awbNumber,
      eventStatus: params.shipmentStatus,
      eventType: isPickedUpOrRto ? "RTO_REQUESTED" : "CANCELLED",
      eventLocation: "",
      instructions: eventDesc,
      eventTimestamp: now,
      source: params.changedBy,
    })

    if (nextOrderStatus !== prevStatus) {
      await appendOrderStatusHistory({
        historyId: `HST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        orderId: match.orderId,
        previousStatus: prevStatus,
        newStatus: nextOrderStatus,
        changedAt: now,
        changedBy: params.changedBy,
        remarks: eventDesc,
      }).catch(() => {})
    }

    invalidateOrdersCache()
    const refreshed = await getAllOrders()
    return { order: refreshed.find((o) => o.orderId === params.orderId) ?? null }
  })
}

// ── Server-Side Sheet Range Pagination ───────────────────────────────────────
export async function fetchSheetPageNewestFirst<T>(params: {
  sheetName: string
  lastCol: string
  page: number
  limit?: number
  mapRow: (row: any[], rowIndex: number) => T | null
  getCreatedAt?: (item: T) => string | undefined | null
}): Promise<{ items: T[]; pagination: PaginationMeta }> {
  const limit = params.limit ?? DEFAULT_PAGE_SIZE
  if (!isSheetsConfigured()) {
    return { items: [], pagination: buildPaginationMeta(0, params.page, limit) }
  }

  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const idRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${params.sheetName}!A2:A`,
    })
    const idRows = idRes.data.values ?? []
    const nonEmptyRowIndices: number[] = []
    for (let i = 0; i < idRows.length; i++) {
      if (idRows[i]?.[0]) {
        nonEmptyRowIndices.push(i + 2)
      }
    }

    const total = nonEmptyRowIndices.length
    const pagination = buildPaginationMeta(total, params.page, limit)
    if (total === 0) {
      return { items: [], pagination }
    }

    const newestFirstIndices = [...nonEmptyRowIndices].reverse()
    const startOffset = (pagination.page - 1) * pagination.limit
    const pageIndices = newestFirstIndices.slice(startOffset, startOffset + pagination.limit)
    if (pageIndices.length === 0) {
      return { items: [], pagination }
    }

    const minRow = Math.min(...pageIndices)
    const maxRow = Math.max(...pageIndices)
    const rangeRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${params.sheetName}!A${minRow}:${params.lastCol}${maxRow}`,
    })
    const rawRows = rangeRes.data.values ?? []
    const rowSet = new Set(pageIndices)

    const mapped: T[] = []
    for (let offset = 0; offset < rawRows.length; offset++) {
      const actualRowIndex = minRow + offset
      if (!rowSet.has(actualRowIndex)) continue
      const item = params.mapRow(rawRows[offset] ?? [], actualRowIndex)
      if (item) mapped.push(item)
    }

    if (params.getCreatedAt) {
      mapped.sort((a, b) => {
        const ta = new Date(params.getCreatedAt!(a) || 0).getTime()
        const tb = new Date(params.getCreatedAt!(b) || 0).getTime()
        return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta)
      })
    } else {
      mapped.reverse()
    }

    return { items: mapped, pagination }
  } catch (err) {
    console.error(`Failed paginated read for ${params.sheetName}:`, err)
    return { items: [], pagination: buildPaginationMeta(0, params.page, limit) }
  }
}

export async function getPaginatedOrdersFromSheet(
  page: number,
  limit = DEFAULT_PAGE_SIZE
): Promise<{ orders: Order[]; pagination: PaginationMeta }> {
  const { items, pagination } = await fetchSheetPageNewestFirst({
    sheetName: "Orders",
    lastCol: "BD",
    page,
    limit,
    mapRow: (r, rowIndex) => {
      const order = mapOrderRow(r, rowIndex)
      return order.orderId ? order : null
    },
    getCreatedAt: (o) => o.createdAt,
  })
  return { orders: items, pagination }
}

export async function getOrderStatusCountsFromSheet(): Promise<Record<string, number>> {
  if (!isSheetsConfigured()) return {}
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Orders!A2:O",
    })
    const rows = res.data.values ?? []
    const counts: Record<string, number> = {}
    const seenOrderIds = new Set<string>()
    for (const r of rows) {
      const orderId = String(r[0] ?? "").trim()
      if (!orderId || seenOrderIds.has(orderId)) continue
      seenOrderIds.add(orderId)

      const paymentStatus = String(r[13] ?? "").trim()
      const status =
        String(r[14] ?? "").trim() ||
        (paymentStatus === "Paid" ? "Accepted" : "Processing")
      counts[status] = (counts[status] || 0) + 1
    }
    return counts
  } catch (err) {
    console.error("Failed to read order status counts:", err)
    return {}
  }
}

// ── Coupon Management & Redemptions (Google Sheets) ─────────────────────────
let couponLockChain: Promise<void> = Promise.resolve()
export async function withCouponLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = couponLockChain
  couponLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

function parseSheetBool(val: unknown): boolean {
  const s = String(val ?? "").trim().toLowerCase()
  return s === "true" || s === "1" || s === "yes"
}

function mapCouponRow(r: any[], rowIndex: number): CouponRecord {
  const rawDist = String(r[11] ?? "Public").trim()
  const distributionType: "Public" | "Personal" = rawDist === "Personal" ? "Personal" : "Public"
  const rawMax = Number(r[12])
  const maxRecipients = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : 50
  return {
    rowIndex,
    couponId: String(r[0] ?? "").trim(),
    couponCode: String(r[1] ?? "").trim().toUpperCase(),
    discountPercentage: Number(r[2]) || 0,
    validFrom: String(r[3] ?? "").trim(),
    validTill: String(r[4] ?? "").trim(),
    bannerImageUrl: String(r[5] ?? "").trim(),
    bannerImagePublicId: String(r[6] ?? "").trim(),
    isPublished: parseSheetBool(r[7]),
    isEnabled: parseSheetBool(r[8]),
    createdAt: String(r[9] ?? "").trim(),
    updatedAt: String(r[10] ?? "").trim(),
    distributionType,
    maxRecipients,
  }
}

export async function getAllCoupons(): Promise<CouponRecord[]> {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Coupons!A2:M",
    })
    const rows = res.data.values ?? []
    return rows
      .map((r, i) => mapCouponRow(r, i + 2))
      .filter((c) => Boolean(c.couponId && c.couponCode))
  } catch (err) {
    console.error("Failed to fetch coupons:", err)
    return []
  }
}

export async function getCouponById(couponId: string): Promise<CouponRecord | null> {
  const all = await getAllCoupons()
  return all.find((c) => c.couponId === couponId) ?? null
}

export async function getCouponByCode(code: string): Promise<CouponRecord | null> {
  const clean = code.trim().toUpperCase()
  if (!clean) return null
  const all = await getAllCoupons()
  return all.find((c) => c.couponCode.toUpperCase() === clean) ?? null
}

export async function createCoupon(
  input: Omit<CouponRecord, "rowIndex" | "createdAt" | "updatedAt" | "distributionType" | "maxRecipients"> & {
    distributionType?: "Public" | "Personal"
    maxRecipients?: number
  }
): Promise<CouponRecord> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }
  await ensureAllSheetsInitialized()
  const now = new Date().toISOString()
  const record: CouponRecord = {
    ...input,
    distributionType: input.distributionType === "Personal" ? "Personal" : "Public",
    maxRecipients:
      input.maxRecipients != null && Number.isFinite(input.maxRecipients) && input.maxRecipients > 0
        ? Math.floor(input.maxRecipients)
        : 50,
    couponCode: input.couponCode.trim().toUpperCase(),
    createdAt: now,
    updatedAt: now,
  }
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Coupons!A:M",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          record.couponId,
          record.couponCode,
          record.discountPercentage,
          record.validFrom,
          record.validTill,
          record.bannerImageUrl,
          record.bannerImagePublicId,
          record.isPublished ? "TRUE" : "FALSE",
          record.isEnabled ? "TRUE" : "FALSE",
          record.createdAt,
          record.updatedAt,
          record.distributionType,
          record.maxRecipients,
        ],
      ],
    },
  })
  return record
}

export async function updateCoupon(
  couponId: string,
  updates: Partial<Omit<CouponRecord, "rowIndex" | "couponId" | "createdAt">>
): Promise<CouponRecord | null> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }
  await ensureAllSheetsInitialized()
  const existing = await getCouponById(couponId)
  if (!existing || !existing.rowIndex) return null

  const now = new Date().toISOString()
  const updated: CouponRecord = {
    ...existing,
    ...updates,
    couponCode: (updates.couponCode ?? existing.couponCode).trim().toUpperCase(),
    updatedAt: now,
  }

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Coupons!A${existing.rowIndex}:M${existing.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          updated.couponId,
          updated.couponCode,
          updated.discountPercentage,
          updated.validFrom,
          updated.validTill,
          updated.bannerImageUrl,
          updated.bannerImagePublicId,
          updated.isPublished ? "TRUE" : "FALSE",
          updated.isEnabled ? "TRUE" : "FALSE",
          updated.createdAt,
          updated.updatedAt,
          updated.distributionType,
          updated.maxRecipients,
        ],
      ],
    },
  })
  return updated
}

function mapCouponRedemptionRow(r: any[], rowIndex: number): CouponRedemptionRecord {
  const rawStatus = String(r[7] ?? "Reserved").trim()
  const redemptionStatus: "Reserved" | "Used" | "Released" =
    rawStatus === "Used" || rawStatus === "Released" ? rawStatus : "Reserved"
  return {
    rowIndex,
    redemptionId: String(r[0] ?? "").trim(),
    couponId: String(r[1] ?? "").trim(),
    couponCode: String(r[2] ?? "").trim().toUpperCase(),
    customerEmail: String(r[3] ?? "").trim().toLowerCase(),
    orderId: String(r[4] ?? "").trim(),
    discountPercentage: Number(r[5]) || 0,
    discountAmount: Number(r[6]) || 0,
    redemptionStatus,
    createdAt: String(r[8] ?? "").trim(),
    confirmedAt: String(r[9] ?? "").trim(),
  }
}

export async function getCouponRedemptions(filters?: {
  couponId?: string
  couponCode?: string
  customerEmail?: string
  orderId?: string
}): Promise<CouponRedemptionRecord[]> {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "CouponRedemptions!A2:J",
    })
    const rows = res.data.values ?? []
    let items = rows
      .map((r, i) => mapCouponRedemptionRow(r, i + 2))
      .filter((item) => Boolean(item.redemptionId))

    if (filters?.couponId) {
      items = items.filter((item) => item.couponId === filters.couponId)
    }
    if (filters?.couponCode) {
      const code = filters.couponCode.trim().toUpperCase()
      items = items.filter((item) => item.couponCode === code)
    }
    if (filters?.customerEmail) {
      const email = filters.customerEmail.trim().toLowerCase()
      items = items.filter((item) => item.customerEmail === email)
    }
    if (filters?.orderId) {
      items = items.filter((item) => item.orderId === filters.orderId)
    }
    return items
  } catch (err) {
    console.error("Failed to fetch coupon redemptions:", err)
    return []
  }
}

export async function reserveCouponRedemption(params: {
  couponId: string
  couponCode: string
  customerEmail: string
  orderId: string
  discountPercentage: number
  discountAmount: number
  markUsedImmediately?: boolean
}): Promise<{ ok: true; redemptionId: string } | { ok: false; error: string }> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }
  const cleanEmail = params.customerEmail.trim().toLowerCase()
  const cleanCode = params.couponCode.trim().toUpperCase()
  const existing = await getCouponRedemptions({
    couponId: params.couponId,
    customerEmail: cleanEmail,
  })

  if (existing.some((r) => r.redemptionStatus === "Used")) {
    return { ok: false, error: "You have already used this coupon." }
  }

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toISOString()
  const status = params.markUsedImmediately ? "Used" : "Reserved"
  const confirmedAt = params.markUsedImmediately ? now : ""

  // Reuse an existing Reserved/Released row for this customer+coupon to avoid cluttering sheet on retries
  const reusable = existing.find((r) => r.redemptionStatus !== "Used" && r.rowIndex)
  if (reusable && reusable.rowIndex) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `CouponRedemptions!A${reusable.rowIndex}:J${reusable.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [
          [
            reusable.redemptionId,
            params.couponId,
            cleanCode,
            cleanEmail,
            params.orderId,
            params.discountPercentage,
            params.discountAmount,
            status,
            now,
            confirmedAt,
          ],
        ],
      },
    })
    return { ok: true, redemptionId: reusable.redemptionId }
  }

  const redemptionId = `RED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "CouponRedemptions!A:J",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          redemptionId,
          params.couponId,
          cleanCode,
          cleanEmail,
          params.orderId,
          params.discountPercentage,
          params.discountAmount,
          status,
          now,
          confirmedAt,
        ],
      ],
    },
  })
  return { ok: true, redemptionId }
}

export async function confirmCouponRedemption(params: {
  couponCode: string
  customerEmail: string
  orderId: string
  discountPercentage: number
  discountAmount: number
  couponId?: string
}): Promise<void> {
  if (!isSheetsConfigured()) return
  const cleanEmail = params.customerEmail.trim().toLowerCase()
  const cleanCode = params.couponCode.trim().toUpperCase()
  if (!cleanEmail || !cleanCode) return

  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toISOString()

  const existing = await getCouponRedemptions({
    couponCode: cleanCode,
    customerEmail: cleanEmail,
  })

  // Idempotent if already marked Used for this order
  if (existing.some((r) => r.redemptionStatus === "Used")) {
    await markCouponRecipientRedeemed({
      couponCode: cleanCode,
      customerEmail: cleanEmail,
      orderId: params.orderId,
    }).catch(() => {})
    return
  }

  const target = existing.find((r) => r.rowIndex)
  if (target && target.rowIndex) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `CouponRedemptions!E${target.rowIndex}:J${target.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [
          [
            params.orderId,
            params.discountPercentage,
            params.discountAmount,
            "Used",
            target.createdAt || now,
            now,
          ],
        ],
      },
    })
    await markCouponRecipientRedeemed({
      couponCode: cleanCode,
      customerEmail: cleanEmail,
      orderId: params.orderId,
    }).catch(() => {})
    return
  }

  const coupon = params.couponId ? null : await getCouponByCode(cleanCode)
  const resolvedCouponId = params.couponId || coupon?.couponId || ""
  const redemptionId = `RED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "CouponRedemptions!A:J",
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          redemptionId,
          resolvedCouponId,
          cleanCode,
          cleanEmail,
          params.orderId,
          params.discountPercentage,
          params.discountAmount,
          "Used",
          now,
          now,
        ],
      ],
    },
  })
  await markCouponRecipientRedeemed({
    couponId: resolvedCouponId || undefined,
    couponCode: cleanCode,
    customerEmail: cleanEmail,
    orderId: params.orderId,
  }).catch(() => {})
}

export async function releaseCouponRedemption(params: {
  couponCode: string
  customerEmail: string
  orderId?: string
}): Promise<void> {
  if (!isSheetsConfigured()) return
  const cleanEmail = params.customerEmail.trim().toLowerCase()
  const cleanCode = params.couponCode.trim().toUpperCase()
  if (!cleanEmail || !cleanCode) return

  const existing = await getCouponRedemptions({
    couponCode: cleanCode,
    customerEmail: cleanEmail,
  })
  const target = existing.find(
    (r) =>
      r.redemptionStatus === "Reserved" &&
      r.rowIndex &&
      (!params.orderId || r.orderId === params.orderId)
  )
  if (!target || !target.rowIndex) return

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `CouponRedemptions!H${target.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: { values: [["Released"]] },
  })
}

// ── Personal Coupon Recipients (Google Sheets) ────────────────────────────────
function mapCouponRecipientRow(r: any[], rowIndex: number): CouponRecipientRecord {
  const rawEmailStatus = String(r[4] ?? "Pending").trim()
  const emailStatus: "Pending" | "Sent" | "Failed" =
    rawEmailStatus === "Sent" || rawEmailStatus === "Failed" ? rawEmailStatus : "Pending"
  const rawRedemptionStatus = String(r[6] ?? "Unused").trim()
  const redemptionStatus: "Unused" | "Redeemed" =
    rawRedemptionStatus === "Redeemed" ? "Redeemed" : "Unused"

  return {
    rowIndex,
    recipientId: String(r[0] ?? "").trim(),
    couponId: String(r[1] ?? "").trim(),
    couponCode: String(r[2] ?? "").trim().toUpperCase(),
    customerEmail: String(r[3] ?? "").trim().toLowerCase(),
    emailStatus,
    sentAt: String(r[5] ?? "").trim(),
    redemptionStatus,
    orderId: String(r[7] ?? "").trim(),
    redeemedAt: String(r[8] ?? "").trim(),
    createdAt: String(r[9] ?? "").trim(),
  }
}

export async function getCouponRecipients(filters?: {
  couponId?: string
  couponCode?: string
  customerEmail?: string
}): Promise<CouponRecipientRecord[]> {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "CouponRecipients!A2:J",
    })
    const rows = res.data.values ?? []
    let items = rows
      .map((r, i) => mapCouponRecipientRow(r, i + 2))
      .filter((item) => Boolean(item.recipientId && item.customerEmail))

    if (filters?.couponId) {
      items = items.filter((item) => item.couponId === filters.couponId)
    }
    if (filters?.couponCode) {
      const code = filters.couponCode.trim().toUpperCase()
      items = items.filter((item) => item.couponCode === code)
    }
    if (filters?.customerEmail) {
      const email = filters.customerEmail.trim().toLowerCase()
      items = items.filter((item) => item.customerEmail === email)
    }
    return items
  } catch (err) {
    console.error("Failed to fetch coupon recipients:", err)
    return []
  }
}

export async function addCouponRecipients(params: {
  couponId: string
  couponCode: string
  emails: string[]
}): Promise<CouponRecipientRecord[]> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }
  await ensureAllSheetsInitialized()
  const existing = await getCouponRecipients({ couponId: params.couponId })
  const existingEmails = new Set(existing.map((r) => r.customerEmail.toLowerCase()))

  const now = new Date().toISOString()
  const cleanCode = params.couponCode.trim().toUpperCase()
  const toInsert: CouponRecipientRecord[] = []

  for (const rawEmail of params.emails) {
    const email = rawEmail.trim().toLowerCase()
    if (!email || existingEmails.has(email)) continue
    existingEmails.add(email)
    toInsert.push({
      recipientId: `RCP-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      couponId: params.couponId,
      couponCode: cleanCode,
      customerEmail: email,
      emailStatus: "Pending",
      sentAt: "",
      redemptionStatus: "Unused",
      orderId: "",
      redeemedAt: "",
      createdAt: now,
    })
  }

  if (toInsert.length === 0) return []

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "CouponRecipients!A:J",
    valueInputOption: "RAW",
    requestBody: {
      values: toInsert.map((r) => [
        r.recipientId,
        r.couponId,
        r.couponCode,
        r.customerEmail,
        r.emailStatus,
        r.sentAt,
        r.redemptionStatus,
        r.orderId,
        r.redeemedAt,
        r.createdAt,
      ]),
    },
  })

  return toInsert
}

export async function updateCouponRecipientEmailStatus(
  recipientId: string,
  emailStatus: "Pending" | "Sent" | "Failed",
  sentAt?: string
): Promise<boolean> {
  if (!isSheetsConfigured()) return false
  const all = await getCouponRecipients()
  const target = all.find((r) => r.recipientId === recipientId)
  if (!target || !target.rowIndex) return false

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `CouponRecipients!E${target.rowIndex}:F${target.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [[emailStatus, sentAt ?? target.sentAt ?? ""]],
    },
  })
  return true
}

export async function removeCouponRecipient(
  couponId: string,
  recipientId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isSheetsConfigured()) return { ok: false, error: "Google Sheets not configured." }
  const all = await getCouponRecipients({ couponId })
  const target = all.find((r) => r.recipientId === recipientId)
  if (!target || !target.rowIndex) {
    return { ok: false, error: "Recipient not found." }
  }
  if (target.redemptionStatus === "Redeemed") {
    return { ok: false, error: "Cannot remove a recipient who has already redeemed the coupon." }
  }

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const meta = await sheets.spreadsheets.get({ spreadsheetId })
  const sheetObj = meta.data.sheets?.find((s) => s.properties?.title === "CouponRecipients")
  const sheetId = sheetObj?.properties?.sheetId
  if (sheetId === undefined) {
    return { ok: false, error: "CouponRecipients sheet not found." }
  }

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: "ROWS",
              startIndex: target.rowIndex - 1,
              endIndex: target.rowIndex,
            },
          },
        },
      ],
    },
  })
  return { ok: true }
}

export async function markCouponRecipientRedeemed(params: {
  couponId?: string
  couponCode: string
  customerEmail: string
  orderId: string
}): Promise<void> {
  if (!isSheetsConfigured()) return
  const cleanEmail = params.customerEmail.trim().toLowerCase()
  const cleanCode = params.couponCode.trim().toUpperCase()
  const recipients = await getCouponRecipients({
    couponId: params.couponId,
    couponCode: params.couponId ? undefined : cleanCode,
    customerEmail: cleanEmail,
  })
  const target = recipients.find(
    (r) => r.rowIndex && r.redemptionStatus !== "Redeemed"
  )
  if (!target || !target.rowIndex) return

  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const now = new Date().toISOString()
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `CouponRecipients!G${target.rowIndex}:I${target.rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [["Redeemed", params.orderId, now]],
    },
  })
}

// ── Utilities ─────────────────────────────────────────────────────────────────
export function slugify(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
}

// ── Registration Email Verifications (Google Sheets) ─────────────────────────
let emailVerificationLockChain: Promise<void> = Promise.resolve()
export async function withEmailVerificationLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = emailVerificationLockChain
  emailVerificationLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

function mapEmailVerificationRow(r: any[], rowIndex: number): EmailVerificationRecord {
  const rawStatus = String(r[5] ?? "Pending").trim()
  const status: EmailVerificationStatus =
    rawStatus === "Verified" || rawStatus === "Expired" || rawStatus === "Consumed"
      ? rawStatus
      : "Pending"
  return {
    rowIndex,
    verificationId: String(r[0] ?? "").trim(),
    email: String(r[1] ?? "").trim().toLowerCase(),
    otpHash: String(r[2] ?? "").trim(),
    attempts: Number(r[3]) || 0,
    maxAttempts: Number(r[4]) || 5,
    status,
    lastSentAt: String(r[6] ?? "").trim(),
    expiresAt: String(r[7] ?? "").trim(),
    verifiedAt: String(r[8] ?? "").trim(),
    createdAt: String(r[9] ?? "").trim(),
  }
}

export async function getLatestEmailVerification(
  email: string
): Promise<EmailVerificationRecord | null> {
  if (!isSheetsConfigured()) return null
  try {
    await ensureAllSheetsInitialized()
    const cleanEmail = email.trim().toLowerCase()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "EmailVerifications!A2:J",
    })
    const rows = res.data.values ?? []
    const matches = rows
      .map((r, i) => mapEmailVerificationRow(r, i + 2))
      .filter((v) => v.verificationId && v.email === cleanEmail)
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))

    return matches[0] ?? null
  } catch (err) {
    console.error("Failed to fetch EmailVerifications:", err)
    return null
  }
}

export async function upsertEmailVerification(params: {
  email: string
  otpHash: string
  expiresAt: string
  maxAttempts: number
  cooldownMs: number
}): Promise<{ ok: true; record: EmailVerificationRecord } | { ok: false; retryAfterSeconds: number }> {
  if (!isSheetsConfigured()) {
    throw new Error("Google Sheets database is not configured.")
  }

  return withEmailVerificationLock(async () => {
    await ensureAllSheetsInitialized()
    const cleanEmail = params.email.trim().toLowerCase()
    const existing = await getLatestEmailVerification(cleanEmail)
    const nowMs = Date.now()
    const now = new Date(nowMs).toISOString()

    if (existing && existing.status !== "Consumed" && existing.lastSentAt) {
      const lastSentMs = new Date(existing.lastSentAt).getTime()
      if (!Number.isNaN(lastSentMs) && nowMs - lastSentMs < params.cooldownMs) {
        const retryAfterSeconds = Math.ceil((params.cooldownMs - (nowMs - lastSentMs)) / 1000)
        return { ok: false, retryAfterSeconds }
      }
    }

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()

    const verificationId = `EVF-${nowMs}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const record: EmailVerificationRecord = {
      verificationId,
      email: cleanEmail,
      otpHash: params.otpHash,
      attempts: 0,
      maxAttempts: params.maxAttempts,
      status: "Pending",
      lastSentAt: now,
      expiresAt: params.expiresAt,
      verifiedAt: "",
      createdAt: now,
    }

    if (existing && existing.rowIndex && existing.status !== "Consumed") {
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `EmailVerifications!A${existing.rowIndex}:J${existing.rowIndex}`,
        valueInputOption: "RAW",
        requestBody: {
          values: [[
            record.verificationId,
            record.email,
            record.otpHash,
            record.attempts,
            record.maxAttempts,
            record.status,
            record.lastSentAt,
            record.expiresAt,
            record.verifiedAt,
            record.createdAt,
          ]],
        },
      })
      return { ok: true, record: { ...record, rowIndex: existing.rowIndex } }
    }

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "EmailVerifications!A:J",
      valueInputOption: "RAW",
      requestBody: {
        values: [[
          record.verificationId,
          record.email,
          record.otpHash,
          record.attempts,
          record.maxAttempts,
          record.status,
          record.lastSentAt,
          record.expiresAt,
          record.verifiedAt,
          record.createdAt,
        ]],
      },
    })
    return { ok: true, record }
  })
}

export async function updateEmailVerificationRecord(
  verificationId: string,
  updates: Partial<Pick<EmailVerificationRecord, "attempts" | "status" | "verifiedAt">>
): Promise<boolean> {
  if (!isSheetsConfigured()) return false
  await ensureAllSheetsInitialized()
  const auth = getAuth()
  const sheets = google.sheets({ version: "v4", auth })
  const spreadsheetId = getSheetId()
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "EmailVerifications!A2:J",
  })
  const rows = res.data.values ?? []
  const idx = rows.findIndex((r) => String(r[0] ?? "").trim() === verificationId)
  if (idx === -1) return false

  const rowIndex = idx + 2
  const current = mapEmailVerificationRow(rows[idx], rowIndex)
  const nextAttempts = updates.attempts ?? current.attempts
  const nextStatus = updates.status ?? current.status
  const nextVerifiedAt = updates.verifiedAt ?? current.verifiedAt

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `EmailVerifications!D${rowIndex}:I${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [[
        nextAttempts,
        current.maxAttempts,
        nextStatus,
        current.lastSentAt,
        current.expiresAt,
        nextVerifiedAt,
      ]],
    },
  })
  return true
}

// ── PM Notifications (Google Sheets) ─────────────────────────────────────────
let notificationLockChain: Promise<void> = Promise.resolve()
export async function withNotificationLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = notificationLockChain
  notificationLockChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

function mapPmNotificationRow(r: any[], rowIndex: number): PmNotificationRecord {
  const rawType = String(r[1] ?? "ORDER_PLACED").trim()
  const type: PmNotificationType =
    rawType === "CANCELLATION_REQUESTED" || rawType === "ORDER_CANCELLED"
      ? rawType
      : "ORDER_PLACED"
  return {
    rowIndex,
    notificationId: String(r[0] ?? "").trim(),
    type,
    title: String(r[2] ?? "").trim(),
    message: String(r[3] ?? "").trim(),
    orderId: String(r[4] ?? "").trim(),
    customerName: String(r[5] ?? "").trim(),
    isRead: parseSheetBool(r[6]),
    createdAt: String(r[7] ?? "").trim(),
    readAt: String(r[8] ?? "").trim(),
  }
}

export async function getPmNotifications(): Promise<PmNotificationRecord[]> {
  if (!isSheetsConfigured()) return []
  try {
    await ensureAllSheetsInitialized()
    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Notifications!A2:I",
    })
    const rows = res.data.values ?? []
    return rows
      .map((r, i) => mapPmNotificationRow(r, i + 2))
      .filter((n) => Boolean(n.notificationId))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
  } catch (err) {
    console.error("Failed to fetch PM notifications:", err)
    return []
  }
}

export async function createPmNotification(params: {
  idempotencyKey?: string
  type: PmNotificationType
  title: string
  message: string
  orderId: string
  customerName: string
  createdAt?: string
}): Promise<PmNotificationRecord | null> {
  if (!isSheetsConfigured()) return null
  return withNotificationLock(async () => {
    await ensureAllSheetsInitialized()
    const existing = await getPmNotifications()
    const notificationId =
      params.idempotencyKey ||
      `NTF-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    const duplicate = existing.find((n) => n.notificationId === notificationId)
    if (duplicate) {
      return duplicate
    }

    const now = params.createdAt || new Date().toISOString()
    const record: PmNotificationRecord = {
      notificationId,
      type: params.type,
      title: params.title,
      message: params.message,
      orderId: params.orderId,
      customerName: params.customerName,
      isRead: false,
      createdAt: now,
      readAt: "",
    }

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "Notifications!A:I",
      valueInputOption: "RAW",
      requestBody: {
        values: [[
          record.notificationId,
          record.type,
          record.title,
          record.message,
          record.orderId,
          record.customerName,
          "FALSE",
          record.createdAt,
          "",
        ]],
      },
    })
    return record
  })
}

export async function updatePmNotificationReadStatus(
  notificationId: string,
  isRead: boolean
): Promise<boolean> {
  if (!isSheetsConfigured()) return false
  return withNotificationLock(async () => {
    const all = await getPmNotifications()
    const target = all.find((n) => n.notificationId === notificationId)
    if (!target || !target.rowIndex) return false

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const readAt = isRead ? new Date().toISOString() : ""
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Notifications!G${target.rowIndex}:I${target.rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[isRead ? "TRUE" : "FALSE", target.createdAt, readAt]],
      },
    })
    return true
  })
}

export async function markAllPmNotificationsRead(): Promise<number> {
  if (!isSheetsConfigured()) return 0
  return withNotificationLock(async () => {
    const all = await getPmNotifications()
    const unread = all.filter((n) => !n.isRead && n.rowIndex)
    if (unread.length === 0) return 0

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const now = new Date().toISOString()

    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data: unread.map((n) => ({
          range: `Notifications!G${n.rowIndex}:I${n.rowIndex}`,
          values: [["TRUE", n.createdAt, now]],
        })),
      },
    })
    return unread.length
  })
}

export async function deletePmNotification(notificationId: string): Promise<boolean> {
  if (!isSheetsConfigured()) return false
  return withNotificationLock(async () => {
    const all = await getPmNotifications()
    const target = all.find((n) => n.notificationId === notificationId)
    if (!target || !target.rowIndex) return false

    const auth = getAuth()
    const sheets = google.sheets({ version: "v4", auth })
    const spreadsheetId = getSheetId()
    const meta = await sheets.spreadsheets.get({ spreadsheetId })
    const sheetObj = meta.data.sheets?.find((s) => s.properties?.title === "Notifications")
    const sheetId = sheetObj?.properties?.sheetId
    if (sheetId === undefined) return false

    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: "ROWS",
                startIndex: target.rowIndex - 1,
                endIndex: target.rowIndex,
              },
            },
          },
        ],
      },
    })
    return true
  })
}

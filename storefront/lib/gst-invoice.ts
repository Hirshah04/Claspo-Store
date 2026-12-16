import type { Order, Product } from "./sheets"

export const SELLER_DETAILS = {
  companyName: "CLASPO UTILITIES PRIVATE LIMITED",
  address: "306, Radhe Kishan Arista, oppo. Hirabhai Tower, Maninagar, Ahmedabad, Gujarat - 380008",
  state: "Gujarat",
  email: "support@claspo.store",
  phone: "+91 6351854283",
} as const

export interface GstInvoiceLineItem {
  productId: string
  productName: string
  description: string
  hsn: string
  quantity: number
  unitPrice: number
  unitDiscount: number
  grossAmount: number
  discountAmount: number
  taxableValue: number
  igstRate: number
  igst: number
  cgst: number
  sgst: number
  cessRate: number
  cess: number
  total: number
}

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/

export function sanitizeGstin(raw?: string | null): string {
  return String(raw || "").trim().toUpperCase()
}

export function isValidGstin(gstin: string): boolean {
  if (!gstin) return true
  return GSTIN_REGEX.test(gstin)
}

export interface GstInvoiceData {
  calculationVersion?: number
  orderId: string
  orderNumber: string
  orderDate: string
  invoiceNumber: string
  invoiceDate: string
  soldBy: typeof SELLER_DETAILS
  customerName: string
  email: string
  phoneNumber: string
  customerGstin?: string
  billingAddress: string
  shippingAddress: string
  isIntraState: boolean
  items: GstInvoiceLineItem[]
  summary: {
    totalQuantity: number
    grossAmount: number
    totalDiscountAmount: number
    totalTaxableValue: number
    totalIgst: number
    totalCgst: number
    totalSgst: number
    totalCess: number
    handlingCharges: number
    walletDiscount: number
    couponDiscountPercent?: number
    couponCode?: string
    grandTotal: number
  }
}

export function formatInvoiceCurrency(n: number): string {
  const val = Number.isFinite(n) ? n : 0
  return `Rs. ${val.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}/-`
}

export function formatInvoicePercent(rate: number): string {
  const r = Number.isFinite(rate) ? rate : 0
  return Number.isInteger(r) ? `${r}%` : `${r.toFixed(2)}%`
}

export interface DetailedCalculationRow {
  label: string
  expression: string
  result: string
  highlight?: boolean
}

export function buildDetailedCalculationRows(invoice: GstInvoiceData): DetailedCalculationRow[] {
  const { items, summary } = invoice
  const fmt = formatInvoiceCurrency
  const totalQty = summary.totalQuantity ?? items.reduce((s, i) => s + i.quantity, 0)

  const qtyExpr =
    items.length > 1
      ? `${items.map((i) => i.quantity).join(" + ")} = ${totalQty}`
      : String(totalQty)

  const grossParts = items.map((i) => {
    const unit = i.unitPrice ?? (i.quantity > 0 ? round2(i.grossAmount / i.quantity) : i.grossAmount)
    return `${fmt(unit)} × ${i.quantity}`
  })
  const grossExpr = `${grossParts.join(" + ")} = ${fmt(summary.grossAmount)}`

  const discParts = items.map((i) => fmt(i.discountAmount))
  const discExpr =
    items.length > 1
      ? `${discParts.join(" + ")} = ${fmt(summary.totalDiscountAmount)}`
      : fmt(summary.totalDiscountAmount)

  const taxableExpr = `${fmt(summary.grossAmount)} - ${fmt(summary.totalDiscountAmount)} = ${fmt(summary.totalTaxableValue)}`

  const igstParts = items.map((i) => fmt(i.igst))
  const igstExpr =
    items.length > 1
      ? `${igstParts.join(" + ")} = ${fmt(summary.totalIgst)}`
      : fmt(summary.totalIgst)

  const handlingText =
    summary.handlingCharges > 0
      ? fmt(summary.handlingCharges)
      : `Free Shipping (${fmt(0)})`

  const walletDiscount = round2(Number(summary.walletDiscount) || 0)
  const couponDiscountPercent = round2(Number(summary.couponDiscountPercent) || 0)

  const grandTotalExpr = fmt(summary.grandTotal)

  return [
    {
      label: "Total Product Quantity",
      expression: qtyExpr,
      result: String(totalQty),
    },
    {
      label: "Gross Amount",
      expression: grossExpr,
      result: fmt(summary.grossAmount),
    },
    {
      label: "Total Discount Amount",
      expression: discExpr,
      result: fmt(summary.totalDiscountAmount),
    },
    {
      label: "Total Taxable Amount",
      expression: taxableExpr,
      result: fmt(summary.totalTaxableValue),
    },
    {
      label: "Total IGST Amount",
      expression: igstExpr,
      result: fmt(summary.totalIgst),
    },
    {
      label: "CLASPO Wallet",
      expression: fmt(walletDiscount),
      result: fmt(walletDiscount),
    },
    {
      label: "Coupon Code Discount (%)",
      expression: formatInvoicePercent(couponDiscountPercent),
      result: formatInvoicePercent(couponDiscountPercent),
    },
    {
      label: "Handling / Shipping Charges",
      expression: handlingText,
      result: handlingText,
    },
    {
      label: "Grand Total",
      expression: grandTotalExpr,
      result: fmt(summary.grandTotal),
      highlight: true,
    },
  ]
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100
}

function computeFinalPayableGrandTotal(params: {
  totalTaxable: number
  totalIgst: number
  handlingCharges: number
  walletDiscount: number
  couponDiscountPercent: number
  couponDiscountAmount?: number
  savedOrderTotalAmount?: number
}): number {
  const merchandiseAfterProductDiscount = round2(params.totalTaxable + params.totalIgst)
  const couponAmount =
    params.couponDiscountAmount != null && Number.isFinite(Number(params.couponDiscountAmount))
      ? round2(Math.max(0, Number(params.couponDiscountAmount)))
      : params.couponDiscountPercent > 0
      ? round2((merchandiseAfterProductDiscount * params.couponDiscountPercent) / 100)
      : 0

  if (
    params.savedOrderTotalAmount != null &&
    Number.isFinite(Number(params.savedOrderTotalAmount)) &&
    (couponAmount > 0 || params.walletDiscount > 0)
  ) {
    return round2(Math.max(0, Number(params.savedOrderTotalAmount)))
  }

  return round2(
    Math.max(
      0,
      merchandiseAfterProductDiscount -
        couponAmount +
        params.handlingCharges -
        params.walletDiscount
    )
  )
}

export function isIntraStateGujarat(address?: string, pincode?: string): boolean {
  const addr = (address || "").toLowerCase()
  if (addr.includes("gujarat") || addr.includes("ahmedabad") || addr.includes("surat") || addr.includes("vadodara") || addr.includes("rajkot")) {
    return true
  }
  const pin = (pincode || "").trim()
  if (/^(36|37|38|39)\d{4}$/.test(pin)) {
    return true
  }
  const pinMatch = addr.match(/\b(3[6-9]\d{4})\b/)
  return Boolean(pinMatch)
}

export function generateUniqueInvoiceNumber(
  existingOrders: Array<{ invoiceNumber?: string }>,
  referenceDate?: string
): string {
  const rawDate = referenceDate ? new Date(referenceDate) : new Date()
  const d = Number.isNaN(rawDate.getTime()) ? new Date() : rawDate

  // Format MM, DD, YY in Asia/Kolkata timezone
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d)
  const mm = parts.find((p) => p.type === "month")?.value ?? String(d.getMonth() + 1).padStart(2, "0")
  const dd = parts.find((p) => p.type === "day")?.value ?? String(d.getDate()).padStart(2, "0")
  const yy = parts.find((p) => p.type === "year")?.value ?? String(d.getFullYear()).slice(-2)

  const used = new Set<string>()
  let maxSeq = 0

  for (const o of existingOrders) {
    const inv = (o.invoiceNumber || "").trim()
    if (!inv) continue
    used.add(inv)
    const claMatch = inv.match(/^CLA\d{4}(\d{5})\d{2}$/)
    if (claMatch) {
      const seq = parseInt(claMatch[1], 10)
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq
      }
    }
  }

  let next = maxSeq + 1
  let candidate = `CLA${mm}${dd}${String(next).padStart(5, "0")}${yy}`
  while (used.has(candidate)) {
    next++
    candidate = `CLA${mm}${dd}${String(next).padStart(5, "0")}${yy}`
  }
  return candidate
}

interface RawOrderItem {
  productId?: string
  id?: string
  name?: string
  description?: string
  shortDescription?: string
  hsn?: string
  colorName?: string
  cname?: string
  packId?: string
  packLabel?: string
  packQuantity?: number
  quantity?: number
  qty?: number
  regularPrice?: number
  discountPrice?: number | null
  effectivePrice?: number
  igstRate?: number
  cess?: number
  grossAmount?: number
  discountAmount?: number
  taxableValue?: number
  igstAmount?: number
  cgstAmount?: number
}

function parseRawOrderItems(itemsField: string): RawOrderItem[] {
  if (!itemsField) return []
  const trimmed = itemsField.trim()
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) return parsed
    } catch {
      // fall through to text parser
    }
  }
  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((segment) => {
      const m = segment.match(/^(.+)\s+x(\d+)$/i)
      return {
        name: m ? m[1].trim() : segment,
        quantity: m ? Math.max(1, parseInt(m[2], 10)) : 1,
      }
    })
}

export function buildGstInvoiceFromOrder(
  order: Order,
  catalogProducts: Product[] = [],
  overrideInvoiceNumber?: string,
  overrideInvoiceDate?: string
): GstInvoiceData {
  // Return frozen snapshot only if it was generated with the current v2 IGST-only forward-pricing formula
  if (order.invoiceSnapshot && order.invoiceSnapshot.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(order.invoiceSnapshot) as GstInvoiceData
      if (parsed && parsed.calculationVersion === 2 && Array.isArray(parsed.items) && parsed.summary) {
        const normalizedItems: GstInvoiceLineItem[] = parsed.items.map((item) => {
          const qty = Math.max(1, Math.floor(Number(item.quantity) || 1))
          const grossAmount = round2(Number(item.grossAmount) || 0)
          const discountAmount = round2(Number(item.discountAmount) || 0)
          const taxableValue = round2(Math.max(0, grossAmount - discountAmount))
          const unitPrice = item.unitPrice != null && Number.isFinite(Number(item.unitPrice))
            ? round2(Number(item.unitPrice))
            : round2(grossAmount / qty)
          const unitDiscount = item.unitDiscount != null && Number.isFinite(Number(item.unitDiscount))
            ? round2(Number(item.unitDiscount))
            : round2(discountAmount / qty)
          const existingTaxSum = round2((Number(item.igst) || 0) + (Number(item.cgst) || 0) + (Number(item.sgst) || 0))
          const igstRate = Number(item.igstRate) > 0
            ? Number(item.igstRate)
            : taxableValue > 0 && existingTaxSum > 0
              ? round2((existingTaxSum * 100) / taxableValue)
              : 0
          const igst = igstRate > 0 ? round2((taxableValue * igstRate) / 100) : existingTaxSum
          const total = round2(taxableValue + igst)
          return {
            ...item,
            quantity: qty,
            unitPrice,
            unitDiscount,
            grossAmount,
            discountAmount,
            taxableValue,
            igstRate,
            igst,
            cgst: 0,
            sgst: 0,
            cessRate: 0,
            cess: 0,
            total,
          }
        })
        const totalQuantity = normalizedItems.reduce((s, i) => s + i.quantity, 0)
        const totalGross = round2(normalizedItems.reduce((s, i) => s + i.grossAmount, 0))
        const totalDiscount = round2(normalizedItems.reduce((s, i) => s + i.discountAmount, 0))
        const totalTaxable = round2(Math.max(0, totalGross - totalDiscount))
        const totalIgst = round2(normalizedItems.reduce((s, i) => s + i.igst, 0))
        const handlingCharges = round2(Number(parsed.summary.handlingCharges ?? order.shippingCharge) || 0)
        const walletDiscount = round2(Number(parsed.summary.walletDiscount ?? order.discount) || 0)
        const couponDiscountPercent = round2(
          Number(parsed.summary.couponDiscountPercent ?? order.couponDiscountPercent) || 0
        )
        const couponCode = (parsed.summary.couponCode ?? order.couponCode ?? "").trim() || undefined
        const grandTotal = computeFinalPayableGrandTotal({
          totalTaxable,
          totalIgst,
          handlingCharges,
          walletDiscount,
          couponDiscountPercent,
          couponDiscountAmount: order.couponDiscountAmount,
          savedOrderTotalAmount: order.totalAmount,
        })

        return {
          ...parsed,
          soldBy: SELLER_DETAILS,
          isIntraState: false,
          customerGstin: parsed.customerGstin || (order.customerGstin ? sanitizeGstin(order.customerGstin) : undefined),
          invoiceNumber: order.invoiceNumber || overrideInvoiceNumber || parsed.invoiceNumber,
          invoiceDate: order.invoiceDate || overrideInvoiceDate || parsed.invoiceDate,
          items: normalizedItems,
          summary: {
            ...parsed.summary,
            totalQuantity,
            grossAmount: totalGross,
            totalDiscountAmount: totalDiscount,
            totalTaxableValue: totalTaxable,
            totalIgst,
            totalCgst: 0,
            totalSgst: 0,
            totalCess: 0,
            handlingCharges,
            walletDiscount,
            couponDiscountPercent,
            ...(couponCode ? { couponCode } : {}),
            grandTotal,
          },
        }
      }
    } catch {
      // rebuild if snapshot JSON is corrupted
    }
  }

  const rawItems = parseRawOrderItems(order.items || order.product)
  const billingAddress = order.billingAddress || order.shippingAddress || ""
  const shippingAddress = order.shippingAddress || billingAddress

  const items: GstInvoiceLineItem[] = rawItems.map((raw) => {
    const qty = Math.max(1, Math.floor(Number(raw.quantity ?? raw.qty) || 1))
    const matched =
      (raw.productId || raw.id
        ? catalogProducts.find((p) => p.productId === (raw.productId || raw.id) || p.id === (raw.productId || raw.id))
        : undefined) ||
      (raw.name
        ? catalogProducts.find((p) => p.name.trim().toLowerCase() === raw.name!.trim().toLowerCase())
        : undefined)

    const matchedPack =
      matched && Array.isArray(matched.packOptions) && matched.packOptions.length > 0 && (raw.packId || raw.packQuantity)
        ? matched.packOptions.find((p) => p.id === raw.packId) ??
          matched.packOptions.find((p) => p.quantity === raw.packQuantity)
        : undefined

    const baseName = raw.name || matched?.name || "Product"
    const variantParts = [raw.packLabel, raw.colorName || raw.cname].filter(Boolean)
    const productName = variantParts.length > 0 ? `${baseName} (${variantParts.join(", ")})` : baseName

    const description =
      (raw.description || raw.shortDescription || matched?.shortDescription || matched?.description || "").trim() ||
      "—"
    const hsn = (raw.hsn || matched?.hsn || "").trim()

    const unitGross =
      raw.regularPrice != null && Number.isFinite(Number(raw.regularPrice)) && Number(raw.regularPrice) > 0
        ? Number(raw.regularPrice)
        : matchedPack?.price ?? matched?.price ?? (raw.grossAmount != null ? Number(raw.grossAmount) : 0)

    const unitEffective =
      raw.effectivePrice != null && Number.isFinite(Number(raw.effectivePrice)) && Number(raw.effectivePrice) > 0
        ? Number(raw.effectivePrice)
        : matchedPack
          ? matchedPack.discountPrice != null && matchedPack.discountPrice > 0 && matchedPack.discountPrice < matchedPack.price
            ? matchedPack.discountPrice
            : matchedPack.price
          : matched
            ? matched.discountPrice != null && matched.discountPrice > 0 && matched.discountPrice < matched.price
              ? matched.discountPrice
              : matched.price
            : unitGross

    const unitDiscount = Math.max(0, round2(unitGross - unitEffective))

    const grossAmount = round2(unitGross * qty)
    const discountAmount = round2(unitDiscount * qty)
    const taxableValue = round2(Math.max(0, grossAmount - discountAmount))

    let igstRate = Number(raw.igstRate ?? matchedPack?.igstRate ?? matched?.igstRate ?? 0) || 0
    const unitIgst =
      raw.igstAmount != null && Number.isFinite(Number(raw.igstAmount))
        ? Number(raw.igstAmount)
        : matchedPack?.igstAmount ?? matched?.igstAmount ?? 0

    // If only an IGST amount was provided without explicit rate, infer the rate
    if (igstRate <= 0 && taxableValue > 0 && unitIgst > 0) {
      igstRate = round2((unitIgst * qty * 100) / taxableValue)
    }

    const igst = igstRate > 0 ? round2((taxableValue * igstRate) / 100) : round2(unitIgst * qty)
    const cgst = 0
    const sgst = 0
    const cessRate = 0
    const cess = 0
    const total = round2(taxableValue + igst)

    return {
      productId: raw.productId || raw.id || matched?.productId || matched?.id || "",
      productName,
      description,
      hsn,
      quantity: qty,
      unitPrice: round2(unitGross),
      unitDiscount: round2(unitDiscount),
      grossAmount,
      discountAmount,
      taxableValue,
      igstRate,
      igst,
      cgst,
      sgst,
      cessRate,
      cess,
      total,
    }
  })

  const totalQuantity = items.reduce((s, i) => s + i.quantity, 0)
  const totalGross = round2(items.reduce((s, i) => s + i.grossAmount, 0))
  const totalDiscount = round2(items.reduce((s, i) => s + i.discountAmount, 0))
  const totalTaxable = round2(Math.max(0, totalGross - totalDiscount))
  const totalIgst = round2(items.reduce((s, i) => s + i.igst, 0))
  const totalCgst = 0
  const totalSgst = 0
  const totalCess = 0
  const handlingCharges = round2(order.shippingCharge || 0)
  const walletDiscount = round2(order.discount || 0)
  const couponDiscountPercent = round2(Number(order.couponDiscountPercent) || 0)
  const couponCode = (order.couponCode || "").trim() || undefined
  const grandTotal = computeFinalPayableGrandTotal({
    totalTaxable,
    totalIgst,
    handlingCharges,
    walletDiscount,
    couponDiscountPercent,
    couponDiscountAmount: order.couponDiscountAmount,
    savedOrderTotalAmount: order.totalAmount,
  })

  return {
    calculationVersion: 2,
    orderId: order.orderId,
    orderNumber: order.orderNumber || "",
    orderDate: order.createdAt || new Date().toISOString(),
    invoiceNumber: order.invoiceNumber || overrideInvoiceNumber || "",
    invoiceDate: order.invoiceDate || overrideInvoiceDate || order.createdAt || new Date().toISOString(),
    soldBy: SELLER_DETAILS,
    customerName: order.customerName || "Customer",
    email: order.email || "",
    phoneNumber: order.phoneNumber || "",
    customerGstin: sanitizeGstin(order.customerGstin) || undefined,
    billingAddress,
    shippingAddress,
    isIntraState: false,
    items,
    summary: {
      totalQuantity,
      grossAmount: totalGross,
      totalDiscountAmount: totalDiscount,
      totalTaxableValue: totalTaxable,
      totalIgst,
      totalCgst,
      totalSgst,
      totalCess,
      handlingCharges,
      walletDiscount,
      couponDiscountPercent,
      ...(couponCode ? { couponCode } : {}),
      grandTotal,
    },
  }
}

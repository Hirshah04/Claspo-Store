"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import Image from "next/image"
import {
  DEFAULT_MAX_COUPON_RECIPIENTS,
  PROVIDER_MAX_COUPON_RECIPIENTS,
  formatIstDisplay,
  isoToIstDateAndTime,
  istDateTimeToIso,
  type CouponDistributionType,
  type CouponStatus,
} from "@/lib/coupons"

interface PmCoupon {
  couponId: string
  couponCode: string
  distributionType: CouponDistributionType
  maxRecipients: number
  discountPercentage: number
  validFrom: string
  validTill: string
  bannerImageUrl: string
  bannerImagePublicId: string
  isPublished: boolean
  isEnabled: boolean
  createdAt: string
  updatedAt: string
  status: CouponStatus
  usedCount?: number
  totalInvited?: number
  emailsSent?: number
  emailsFailed?: number
  emailsPending?: number
  couponsRedeemed?: number
  couponsUnused?: number
}

interface RecipientRow {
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

interface CheckResult {
  validRegistered: string[]
  unregistered: string[]
  invalidFormat: string[]
  alreadyInvited: string[]
  duplicatesRemoved: number
  currentInvitedCount: number
  maxRecipients: number
}

const STATUS_BADGE: Record<CouponStatus, { bg: string; color: string; border: string }> = {
  Active: { bg: "#ECFDF5", color: "#059669", border: "#A7F3D0" },
  Scheduled: { bg: "#EFF6FF", color: "#2563EB", border: "#BFDBFE" },
  Expired: { bg: "#F3F4F6", color: "#6B7280", border: "#E5E7EB" },
  Disabled: { bg: "#FEF2F2", color: "#DC2626", border: "#FECACA" },
}

export default function CouponsClient() {
  const [coupons, setCoupons] = useState<PmCoupon[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [statusFilter, setStatusFilter] = useState<"All" | CouponStatus>("All")
  const [searchQuery, setSearchQuery] = useState("")

  // Form state
  const [showForm, setShowForm] = useState(false)
  const [editingCoupon, setEditingCoupon] = useState<PmCoupon | null>(null)
  const [couponCode, setCouponCode] = useState("")
  const [distributionType, setDistributionType] = useState<CouponDistributionType>("Public")
  const [maxRecipients, setMaxRecipients] = useState(String(DEFAULT_MAX_COUPON_RECIPIENTS))
  const [generatingCode, setGeneratingCode] = useState(false)
  const [discountPercentage, setDiscountPercentage] = useState("")
  const [validFromDate, setValidFromDate] = useState("")
  const [validFromTime, setValidFromTime] = useState("")
  const [validTillDate, setValidTillDate] = useState("")
  const [validTillTime, setValidTillTime] = useState("")
  const [bannerImageUrl, setBannerImageUrl] = useState("")
  const [bannerImagePublicId, setBannerImagePublicId] = useState("")
  const [uploadingBanner, setUploadingBanner] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState("")
  const [togglingId, setTogglingId] = useState<string | null>(null)

  // Recipient management state
  const [activeRecipientCoupon, setActiveRecipientCoupon] = useState<PmCoupon | null>(null)
  const [recipients, setRecipients] = useState<RecipientRow[]>([])
  const [recipientsLoading, setRecipientsLoading] = useState(false)
  const [rawEmailsInput, setRawEmailsInput] = useState("")
  const [checkingEmails, setCheckingEmails] = useState(false)
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null)
  const [addingRecipients, setAddingRecipients] = useState(false)
  const [sendingEmails, setSendingEmails] = useState(false)
  const [recipientError, setRecipientError] = useState("")
  const [sendSummary, setSendSummary] = useState("")

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(""), 3500)
  }

  const fetchCoupons = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await fetch("/api/product-manager/coupons", { cache: "no-store" })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || "Failed to load coupons")
      } else {
        setCoupons(data.coupons || [])
      }
    } catch {
      setError("Network error while loading coupons.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchCoupons()
  }, [fetchCoupons])

  const fetchGeneratedCode = useCallback(async () => {
    setGeneratingCode(true)
    try {
      const res = await fetch("/api/product-manager/coupons/generate-code", { cache: "no-store" })
      const data = await res.json()
      if (res.ok && data.couponCode) {
        setCouponCode(data.couponCode)
      } else {
        setFormError(data.error || "Failed to generate coupon code.")
      }
    } catch {
      setFormError("Network error generating coupon code.")
    } finally {
      setGeneratingCode(false)
    }
  }, [])

  const loadRecipients = useCallback(async (coupon: PmCoupon) => {
    setActiveRecipientCoupon(coupon)
    setRecipientsLoading(true)
    setRecipientError("")
    setSendSummary("")
    setCheckResult(null)
    try {
      const res = await fetch(
        `/api/product-manager/coupons/${encodeURIComponent(coupon.couponId)}/recipients`,
        { cache: "no-store" }
      )
      const data = await res.json()
      if (!res.ok) {
        setRecipientError(data.error || "Failed to load recipients.")
      } else {
        setRecipients(data.recipients || [])
      }
    } catch {
      setRecipientError("Network error loading recipients.")
    } finally {
      setRecipientsLoading(false)
    }
  }, [])

  function openCreateForm() {
    setEditingCoupon(null)
    setFormError("")
    setDistributionType("Public")
    setMaxRecipients(String(DEFAULT_MAX_COUPON_RECIPIENTS))
    setDiscountPercentage("")
    const nowIst = isoToIstDateAndTime(new Date().toISOString())
    const weekLaterIst = isoToIstDateAndTime(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString())
    setValidFromDate(nowIst.date)
    setValidFromTime(nowIst.time)
    setValidTillDate(weekLaterIst.date)
    setValidTillTime(weekLaterIst.time)
    setBannerImageUrl("")
    setBannerImagePublicId("")
    setShowForm(true)
    void fetchGeneratedCode()
  }

  function openEditForm(coupon: PmCoupon) {
    setEditingCoupon(coupon)
    setFormError("")
    setCouponCode(coupon.couponCode)
    setDistributionType(coupon.distributionType || "Public")
    setMaxRecipients(String(coupon.maxRecipients || DEFAULT_MAX_COUPON_RECIPIENTS))
    setDiscountPercentage(String(coupon.discountPercentage))
    const fromIst = isoToIstDateAndTime(coupon.validFrom)
    const tillIst = isoToIstDateAndTime(coupon.validTill)
    setValidFromDate(fromIst.date)
    setValidFromTime(fromIst.time)
    setValidTillDate(tillIst.date)
    setValidTillTime(tillIst.time)
    setBannerImageUrl(coupon.bannerImageUrl || "")
    setBannerImagePublicId(coupon.bannerImagePublicId || "")
    setShowForm(true)
  }

  async function handleBannerUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFormError("")
    setUploadingBanner(true)
    try {
      const formData = new FormData()
      formData.append("file", file)
      formData.append("productId", "coupon_banners")
      formData.append("resourceType", "image")

      const res = await fetch("/api/product-manager/upload", {
        method: "POST",
        body: formData,
      })
      const data = await res.json()
      if (!res.ok || !data.media?.url) {
        setFormError(data.error || "Failed to upload banner image.")
      } else {
        setBannerImageUrl(data.media.url)
        setBannerImagePublicId(data.media.publicId || "")
        showToast("Banner image uploaded to Cloudinary.")
      }
    } catch {
      setFormError("Network error uploading banner image.")
    } finally {
      setUploadingBanner(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  async function handleSaveCoupon(publishBanner: boolean, openRecipientsAfter = false) {
    setFormError("")

    const pct = Number(discountPercentage)
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      setFormError("Discount percentage must be greater than 0 and not exceed 100.")
      return
    }

    const limitNum = Number(maxRecipients)
    if (
      distributionType === "Personal" &&
      (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > PROVIDER_MAX_COUPON_RECIPIENTS)
    ) {
      setFormError(
        `Recipient limit must be a whole number between 1 and ${PROVIDER_MAX_COUPON_RECIPIENTS}.`
      )
      return
    }

    if (!validFromDate || !validFromTime || !validTillDate || !validTillTime) {
      setFormError("Please select start and expiry dates and times.")
      return
    }

    const fromIso = istDateTimeToIso(validFromDate, validFromTime)
    const tillIso = istDateTimeToIso(validTillDate, validTillTime)
    if (!fromIso || !tillIso) {
      setFormError("Invalid date or time format.")
      return
    }

    if (new Date(tillIso).getTime() <= new Date(fromIso).getTime()) {
      setFormError("Expiry date and time must be later than the starting date and time.")
      return
    }

    if (distributionType === "Public" && publishBanner && !bannerImageUrl) {
      setFormError("Please upload a banner image before publishing a Public coupon.")
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        couponCode,
        distributionType,
        maxRecipients: distributionType === "Personal" ? limitNum : DEFAULT_MAX_COUPON_RECIPIENTS,
        discountPercentage: pct,
        validFromDate,
        validFromTime,
        validTillDate,
        validTillTime,
        bannerImageUrl,
        bannerImagePublicId,
        isPublished: publishBanner,
        isEnabled: editingCoupon ? editingCoupon.isEnabled : true,
      }

      const url = editingCoupon
        ? `/api/product-manager/coupons/${encodeURIComponent(editingCoupon.couponId)}`
        : "/api/product-manager/coupons"

      const res = await fetch(url, {
        method: editingCoupon ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        setFormError(data.error || "Failed to save coupon.")
        return
      }

      showToast(
        publishBanner
          ? `Coupon ${data.coupon?.couponCode || couponCode} saved and published!`
          : `Coupon ${data.coupon?.couponCode || couponCode} saved.`
      )
      setShowForm(false)
      setEditingCoupon(null)
      await fetchCoupons()
      if (openRecipientsAfter && data.coupon) {
        await loadRecipients(data.coupon)
      }
    } catch {
      setFormError("Network error saving coupon.")
    } finally {
      setSubmitting(false)
    }
  }

  async function handleToggleEnabled(coupon: PmCoupon) {
    setTogglingId(coupon.couponId)
    try {
      const res = await fetch(
        `/api/product-manager/coupons/${encodeURIComponent(coupon.couponId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isEnabled: !coupon.isEnabled }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        showToast("Error: " + (data.error || "Failed to update coupon"))
      } else {
        showToast(coupon.isEnabled ? "Coupon disabled." : "Coupon enabled.")
        await fetchCoupons()
      }
    } catch {
      showToast("Error: Network error updating coupon.")
    } finally {
      setTogglingId(null)
    }
  }

  async function handleCheckRecipients() {
    if (!activeRecipientCoupon) return
    if (!rawEmailsInput.trim()) {
      setRecipientError("Please enter one or more customer email addresses.")
      return
    }
    setCheckingEmails(true)
    setRecipientError("")
    setCheckResult(null)
    try {
      const res = await fetch(
        `/api/product-manager/coupons/${encodeURIComponent(activeRecipientCoupon.couponId)}/recipients/check`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rawEmails: rawEmailsInput }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        setRecipientError(data.error || "Failed to validate emails.")
      } else {
        setCheckResult(data)
      }
    } catch {
      setRecipientError("Network error checking emails.")
    } finally {
      setCheckingEmails(false)
    }
  }

  async function handleAddValidatedRecipients() {
    if (!activeRecipientCoupon || !checkResult || checkResult.validRegistered.length === 0) return
    setAddingRecipients(true)
    setRecipientError("")
    try {
      const res = await fetch(
        `/api/product-manager/coupons/${encodeURIComponent(activeRecipientCoupon.couponId)}/recipients`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emails: checkResult.validRegistered }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        setRecipientError(data.error || "Failed to add recipients.")
      } else {
        showToast(`Added ${data.added?.length || 0} registered recipient(s).`)
        setRawEmailsInput("")
        setCheckResult(null)
        await Promise.all([loadRecipients(activeRecipientCoupon), fetchCoupons()])
      }
    } catch {
      setRecipientError("Network error adding recipients.")
    } finally {
      setAddingRecipients(false)
    }
  }

  async function handleRemoveRecipient(recipientId: string) {
    if (!activeRecipientCoupon) return
    setRecipientError("")
    try {
      const res = await fetch(
        `/api/product-manager/coupons/${encodeURIComponent(activeRecipientCoupon.couponId)}/recipients?recipientId=${encodeURIComponent(recipientId)}`,
        { method: "DELETE" }
      )
      const data = await res.json()
      if (!res.ok) {
        setRecipientError(data.error || "Failed to remove recipient.")
      } else {
        showToast("Recipient removed.")
        await Promise.all([loadRecipients(activeRecipientCoupon), fetchCoupons()])
      }
    } catch {
      setRecipientError("Network error removing recipient.")
    }
  }

  async function handleSendEmails(mode: "pending" | "retry_failed") {
    if (!activeRecipientCoupon) return
    setSendingEmails(true)
    setRecipientError("")
    setSendSummary("")
    try {
      const res = await fetch(
        `/api/product-manager/coupons/${encodeURIComponent(activeRecipientCoupon.couponId)}/send`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode }),
        }
      )
      const data = await res.json()
      if (!res.ok) {
        setRecipientError(data.error || "Failed to send emails.")
      } else {
        setSendSummary(
          `Sent: ${data.sentCount || 0} • Failed: ${data.failedCount || 0}${data.message ? ` (${data.message})` : ""}`
        )
        await Promise.all([loadRecipients(activeRecipientCoupon), fetchCoupons()])
      }
    } catch {
      setRecipientError("Network error sending coupon invitations.")
    } finally {
      setSendingEmails(false)
    }
  }

  const filteredCoupons = coupons.filter((c) => {
    if (statusFilter !== "All" && c.status !== statusFilter) return false
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase()
      return c.couponCode.toLowerCase().includes(q)
    }
    return true
  })

  const statusCounts = {
    All: coupons.length,
    Active: coupons.filter((c) => c.status === "Active").length,
    Scheduled: coupons.filter((c) => c.status === "Scheduled").length,
    Expired: coupons.filter((c) => c.status === "Expired").length,
    Disabled: coupons.filter((c) => c.status === "Disabled").length,
  }

  const pendingCount = recipients.filter((r) => r.emailStatus === "Pending").length
  const failedCount = recipients.filter((r) => r.emailStatus === "Failed").length
  const sentCount = recipients.filter((r) => r.emailStatus === "Sent").length
  const redeemedCount = recipients.filter((r) => r.redemptionStatus === "Redeemed").length

  return (
    <div>
      {toast && (
        <div
          style={{
            position: "fixed",
            top: 20,
            right: 20,
            background: toast.startsWith("Error") ? "#DC2626" : "#16a34a",
            color: "#fff",
            padding: "12px 20px",
            borderRadius: 10,
            fontWeight: 600,
            fontSize: 14,
            zIndex: 9999,
            boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
          }}
        >
          {toast}
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 14,
          marginBottom: 22,
        }}
      >
        <div>
          <h1 className="pm-page-title">Coupon Management</h1>
          <p style={{ fontSize: 14, color: "#6B7280", marginTop: 4, marginBottom: 0 }}>
            Create Public or Personal coupons, manage recipients, and publish hero banners (IST / Asia/Kolkata).
          </p>
        </div>
        <button type="button" className="pm-btn pm-btn-primary" onClick={openCreateForm}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Create Coupon
        </button>
      </div>

      {/* Create / Edit Coupon Form */}
      {showForm && (
        <div className="pm-card" style={{ padding: 24, marginBottom: 24 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0, color: "#17191C" }}>
              {editingCoupon ? `Edit Coupon (${editingCoupon.couponCode})` : "Create New Coupon"}
            </h2>
            <button
              type="button"
              className="pm-btn pm-btn-secondary"
              style={{ padding: "6px 12px", fontSize: 13 }}
              onClick={() => {
                setShowForm(false)
                setEditingCoupon(null)
              }}
            >
              Cancel
            </button>
          </div>

          {formError && (
            <div
              style={{
                background: "#FEF2F2",
                border: "1px solid #FECACA",
                color: "#B91C1C",
                padding: "10px 14px",
                borderRadius: 8,
                fontSize: 13.5,
                fontWeight: 600,
                marginBottom: 16,
              }}
            >
              {formError}
            </div>
          )}

          {/* Distribution Type Selector */}
          <div style={{ marginBottom: 18, padding: 14, borderRadius: 10, background: "#F9FAFB", border: "1px solid #E5E7EB" }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 8 }}>
              Coupon Distribution Type *
            </label>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {(
                [
                  {
                    value: "Public" as const,
                    title: "Public Coupon",
                    desc: "Available to all eligible registered customers & shown on homepage hero banner.",
                  },
                  {
                    value: "Personal" as const,
                    title: "Personal Coupon",
                    desc: "Restricted to specific invited registered customer emails. Hidden from homepage.",
                  },
                ]
              ).map((opt) => {
                const selected = distributionType === opt.value
                return (
                  <label
                    key={opt.value}
                    style={{
                      flex: "1 1 240px",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 10,
                      padding: 12,
                      borderRadius: 8,
                      border: selected ? "2px solid #F36B12" : "1px solid #D1D5DB",
                      background: selected ? "#FFF7ED" : "#FFFFFF",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="radio"
                      name="distributionType"
                      value={opt.value}
                      checked={selected}
                      onChange={() => setDistributionType(opt.value)}
                      style={{ marginTop: 3, accentColor: "#F36B12" }}
                    />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: "#17191C" }}>{opt.title}</div>
                      <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>{opt.desc}</div>
                    </div>
                  </label>
                )
              })}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 18 }}>
            {/* Auto-generated Coupon Code */}
            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                Coupon Code (Auto-Generated, 9 Characters)
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="text"
                  value={generatingCode ? "Generating..." : couponCode}
                  readOnly
                  style={{
                    flex: 1,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid #D1D5DB",
                    background: "#F9FAFB",
                    fontFamily: "monospace",
                    fontWeight: 800,
                    fontSize: 16,
                    letterSpacing: "0.1em",
                    color: "#17191C",
                  }}
                />
                {!editingCoupon && (
                  <button
                    type="button"
                    className="pm-btn pm-btn-secondary"
                    style={{ padding: "10px 14px", fontSize: 13 }}
                    disabled={generatingCode}
                    onClick={fetchGeneratedCode}
                  >
                    Regenerate
                  </button>
                )}
              </div>
            </div>

            {/* Discount Percentage */}
            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                Discount Percentage (%) *
              </label>
              <input
                type="number"
                min={0.01}
                max={100}
                step="0.01"
                placeholder="e.g. 15"
                value={discountPercentage}
                onChange={(e) => setDiscountPercentage(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: "1px solid #D1D5DB",
                  fontSize: 14,
                }}
              />
            </div>

            {/* Max Recipients (Personal only) */}
            {distributionType === "Personal" && (
              <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                  Maximum Recipients (Provider Cap: {PROVIDER_MAX_COUPON_RECIPIENTS})
                </label>
                <input
                  type="number"
                  min={1}
                  max={PROVIDER_MAX_COUPON_RECIPIENTS}
                  value={maxRecipients}
                  onChange={(e) => setMaxRecipients(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid #D1D5DB",
                    fontSize: 14,
                  }}
                />
              </div>
            )}

            {/* Valid From */}
            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                Valid From (IST / Asia/Kolkata) *
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input
                  type="date"
                  value={validFromDate}
                  onChange={(e) => setValidFromDate(e.target.value)}
                  style={{ padding: "9px 10px", borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 13.5 }}
                />
                <input
                  type="time"
                  value={validFromTime}
                  onChange={(e) => setValidFromTime(e.target.value)}
                  style={{ padding: "9px 10px", borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 13.5 }}
                />
              </div>
            </div>

            {/* Valid Till */}
            <div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
                Valid Till / Expiry (IST / Asia/Kolkata) *
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input
                  type="date"
                  value={validTillDate}
                  onChange={(e) => setValidTillDate(e.target.value)}
                  style={{ padding: "9px 10px", borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 13.5 }}
                />
                <input
                  type="time"
                  value={validTillTime}
                  onChange={(e) => setValidTillTime(e.target.value)}
                  style={{ padding: "9px 10px", borderRadius: 8, border: "1px solid #D1D5DB", fontSize: 13.5 }}
                />
              </div>
            </div>
          </div>

          {/* Banner Upload & Preview */}
          <div style={{ marginTop: 20, paddingTop: 18, borderTop: "1px solid #E5E7EB" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ fontSize: 13.5, fontWeight: 700, color: "#374151" }}>
                  Coupon Banner Image (Cloudinary)
                </label>
                <p style={{ fontSize: 12, color: "#6B7280", margin: "2px 0 0" }}>
                  {distributionType === "Public"
                    ? "Displayed on the homepage hero banner with a responsive code & validity overlay."
                    : "Included in the personal coupon invitation email."}
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  onChange={handleBannerUpload}
                  style={{ display: "none" }}
                />
                <button
                  type="button"
                  className="pm-btn pm-btn-secondary"
                  disabled={uploadingBanner}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadingBanner
                    ? "Uploading..."
                    : bannerImageUrl
                    ? "Replace Image"
                    : "Upload Banner Image"}
                </button>
              </div>
            </div>

            {bannerImageUrl && (
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  maxWidth: 600,
                  height: 220,
                  borderRadius: 12,
                  overflow: "hidden",
                  border: "1px solid #E5E7EB",
                  background: "#F9FAFB",
                }}
              >
                <Image src={bannerImageUrl} alt="Coupon Banner Preview" fill unoptimized style={{ objectFit: "cover" }} />
              </div>
            )}
          </div>

          {/* Form Actions */}
          <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 22 }}>
            <button
              type="button"
              className="pm-btn pm-btn-secondary"
              disabled={submitting || uploadingBanner || generatingCode}
              onClick={() => handleSaveCoupon(false, false)}
            >
              {submitting ? "Saving..." : "Save Without Publishing"}
            </button>
            {distributionType === "Personal" ? (
              <button
                type="button"
                className="pm-btn pm-btn-primary"
                disabled={submitting || uploadingBanner || generatingCode}
                onClick={() => handleSaveCoupon(true, true)}
              >
                {submitting ? "Saving..." : "Save & Manage Recipients"}
              </button>
            ) : (
              <button
                type="button"
                className="pm-btn pm-btn-primary"
                disabled={submitting || uploadingBanner || generatingCode}
                onClick={() => handleSaveCoupon(true, false)}
              >
                {submitting ? "Publishing..." : "Publish / Upload Banner"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Personal Coupon Recipient Management Panel */}
      {activeRecipientCoupon && (
        <div className="pm-card" style={{ padding: 24, marginBottom: 24, border: "2px solid #F36B12" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0, color: "#17191C" }}>
                  Recipients for {activeRecipientCoupon.couponCode}
                </h2>
                <span style={{ fontSize: 12.5, fontWeight: 700, padding: "3px 10px", borderRadius: 9999, background: "#FFF7ED", color: "#D9570A", border: "1px solid #FED7AA" }}>
                  {recipients.length} / {activeRecipientCoupon.maxRecipients} Invited (Max {PROVIDER_MAX_COUPON_RECIPIENTS})
                </span>
              </div>
              <p style={{ fontSize: 13, color: "#6B7280", margin: "4px 0 0" }}>
                {activeRecipientCoupon.discountPercentage}% OFF • {formatIstDisplay(activeRecipientCoupon.validFrom)} to {formatIstDisplay(activeRecipientCoupon.validTill)}
              </p>
            </div>
            <button
              type="button"
              className="pm-btn pm-btn-secondary"
              style={{ padding: "6px 12px", fontSize: 13 }}
              onClick={() => setActiveRecipientCoupon(null)}
            >
              Close
            </button>
          </div>

          {/* Stats Row */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, marginBottom: 18 }}>
            {[
              { label: "Total Invited", value: recipients.length },
              { label: "Emails Sent", value: sentCount },
              { label: "Emails Failed", value: failedCount },
              { label: "Pending Send", value: pendingCount },
              { label: "Redeemed", value: redeemedCount },
              { label: "Not Yet Redeemed", value: Math.max(0, recipients.length - redeemedCount) },
            ].map((stat) => (
              <div key={stat.label} style={{ padding: "10px 12px", borderRadius: 8, background: "#F9FAFB", border: "1px solid #E5E7EB" }}>
                <div style={{ fontSize: 11.5, color: "#6B7280", fontWeight: 600 }}>{stat.label}</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: "#17191C", marginTop: 2 }}>{stat.value}</div>
              </div>
            ))}
          </div>

          {recipientError && (
            <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", padding: "10px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
              {recipientError}
            </div>
          )}

          {sendSummary && (
            <div style={{ background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46", padding: "10px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
              {sendSummary}
            </div>
          )}

          {/* Add Recipients Input */}
          <div style={{ background: "#F9FAFB", border: "1px solid #E5E7EB", borderRadius: 10, padding: 14, marginBottom: 18 }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#374151", marginBottom: 6 }}>
              Add Registered Customer Emails (comma or newline separated)
            </label>
            <textarea
              rows={3}
              placeholder={"customer1@gmail.com\ncustomer2@gmail.com"}
              value={rawEmailsInput}
              onChange={(e) => {
                setRawEmailsInput(e.target.value)
                setCheckResult(null)
              }}
              style={{
                width: "100%",
                padding: "10px 12px",
                borderRadius: 8,
                border: "1px solid #D1D5DB",
                fontSize: 13.5,
                fontFamily: "monospace",
                background: "#FFFFFF",
              }}
            />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
              <button
                type="button"
                className="pm-btn pm-btn-secondary"
                disabled={checkingEmails || recipients.length >= activeRecipientCoupon.maxRecipients}
                onClick={handleCheckRecipients}
              >
                {checkingEmails ? "Checking Customers..." : "Validate Emails"}
              </button>
              {recipients.length >= activeRecipientCoupon.maxRecipients && (
                <span style={{ fontSize: 12.5, fontWeight: 700, color: "#DC2626" }}>
                  Recipient limit reached ({activeRecipientCoupon.maxRecipients}). Increase limit in Edit Coupon if needed.
                </span>
              )}
            </div>

            {checkResult && (
              <div style={{ marginTop: 12, padding: 12, borderRadius: 8, background: "#FFFFFF", border: "1px solid #E5E7EB", fontSize: 13 }}>
                {checkResult.duplicatesRemoved > 0 && (
                  <div style={{ color: "#4B5563", marginBottom: 4 }}>
                    Removed {checkResult.duplicatesRemoved} duplicate email(s).
                  </div>
                )}
                {checkResult.invalidFormat.length > 0 && (
                  <div style={{ color: "#DC2626", fontWeight: 600, marginBottom: 4 }}>
                    Invalid email format (skipped): {checkResult.invalidFormat.join(", ")}
                  </div>
                )}
                {checkResult.unregistered.length > 0 && (
                  <div style={{ color: "#D97706", fontWeight: 600, marginBottom: 4 }}>
                    Warning — Not registered CLASPO customers (not authorized): {checkResult.unregistered.join(", ")}
                  </div>
                )}
                {checkResult.alreadyInvited.length > 0 && (
                  <div style={{ color: "#6B7280", marginBottom: 4 }}>
                    Already invited (skipped): {checkResult.alreadyInvited.join(", ")}
                  </div>
                )}
                <div style={{ color: "#059669", fontWeight: 700, marginTop: 4 }}>
                  Eligible registered recipients ready to add: {checkResult.validRegistered.length}
                </div>
                {checkResult.validRegistered.length > 0 && (
                  <div style={{ marginTop: 8, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="pm-btn pm-btn-primary"
                      disabled={addingRecipients}
                      onClick={handleAddValidatedRecipients}
                    >
                      {addingRecipients
                        ? "Adding..."
                        : `Add ${checkResult.validRegistered.length} Eligible Recipient(s)`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Send & Retry Actions */}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
            <button
              type="button"
              className="pm-btn pm-btn-primary"
              disabled={sendingEmails || pendingCount === 0}
              onClick={() => handleSendEmails("pending")}
            >
              {sendingEmails ? "Sending Invitations..." : `Send Coupon (${pendingCount} Pending)`}
            </button>
            {failedCount > 0 && (
              <button
                type="button"
                className="pm-btn pm-btn-secondary"
                style={{ color: "#DC2626", borderColor: "#FECACA" }}
                disabled={sendingEmails}
                onClick={() => handleSendEmails("retry_failed")}
              >
                {sendingEmails ? "Retrying..." : `Retry Failed Emails (${failedCount})`}
              </button>
            )}
          </div>

          {/* Recipient Table */}
          {recipientsLoading ? (
            <div style={{ padding: 20, textAlign: "center", color: "#6B7280" }}>Loading recipients...</div>
          ) : recipients.length === 0 ? (
            <div style={{ padding: 20, textAlign: "center", color: "#6B7280", border: "1px dashed #D1D5DB", borderRadius: 8 }}>
              No recipients added yet. Enter registered customer emails above to invite them.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #E5E7EB", textAlign: "left", color: "#6B7280" }}>
                    <th style={{ padding: "8px 10px" }}>Customer Email</th>
                    <th style={{ padding: "8px 10px" }}>Email Status</th>
                    <th style={{ padding: "8px 10px" }}>Redemption</th>
                    <th style={{ padding: "8px 10px" }}>Order ID</th>
                    <th style={{ padding: "8px 10px", textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {recipients.map((r) => (
                    <tr key={r.recipientId} style={{ borderBottom: "1px solid #F3F4F6" }}>
                      <td style={{ padding: "9px 10px", fontFamily: "monospace", fontWeight: 600 }}>{r.customerEmail}</td>
                      <td style={{ padding: "9px 10px" }}>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 9999,
                            background:
                              r.emailStatus === "Sent"
                                ? "#ECFDF5"
                                : r.emailStatus === "Failed"
                                ? "#FEF2F2"
                                : "#EFF6FF",
                            color:
                              r.emailStatus === "Sent"
                                ? "#059669"
                                : r.emailStatus === "Failed"
                                ? "#DC2626"
                                : "#2563EB",
                          }}
                        >
                          {r.emailStatus}
                        </span>
                      </td>
                      <td style={{ padding: "9px 10px" }}>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 9999,
                            background: r.redemptionStatus === "Redeemed" ? "#ECFDF5" : "#F3F4F6",
                            color: r.redemptionStatus === "Redeemed" ? "#059669" : "#4B5563",
                          }}
                        >
                          {r.redemptionStatus}
                        </span>
                      </td>
                      <td style={{ padding: "9px 10px", fontFamily: "monospace", color: "#6B7280" }}>
                        {r.orderId || "—"}
                      </td>
                      <td style={{ padding: "9px 10px", textAlign: "right" }}>
                        {r.redemptionStatus !== "Redeemed" && (
                          <button
                            type="button"
                            onClick={() => handleRemoveRecipient(r.recipientId)}
                            style={{ background: "transparent", border: "none", color: "#DC2626", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                          >
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div
        className="pm-card"
        style={{
          padding: "14px 18px",
          marginBottom: 20,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {(["All", "Active", "Scheduled", "Expired", "Disabled"] as const).map((tab) => {
            const active = statusFilter === tab
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`pm-btn ${active ? "pm-btn-primary" : "pm-btn-secondary"}`}
                style={{ padding: "7px 14px", fontSize: 13, borderRadius: 9999 }}
              >
                {tab} ({statusCounts[tab]})
              </button>
            )
          })}
        </div>

        <input
          type="text"
          placeholder="Search by coupon code..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{
            minWidth: 220,
            padding: "8px 12px",
            borderRadius: 8,
            border: "1px solid #D1D5DB",
            fontSize: 13.5,
          }}
        />
      </div>

      {/* Coupons List */}
      {loading ? (
        <div className="pm-card" style={{ padding: 36, textAlign: "center", color: "#6B7280" }}>
          Loading coupons...
        </div>
      ) : error ? (
        <div className="pm-card" style={{ padding: 24, color: "#DC2626", fontWeight: 600 }}>
          {error}
        </div>
      ) : filteredCoupons.length === 0 ? (
        <div className="pm-card" style={{ padding: 36, textAlign: "center", color: "#6B7280" }}>
          No coupons found. Click &ldquo;Create Coupon&rdquo; to create your first promotional offer.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          {filteredCoupons.map((coupon) => {
            const badge = STATUS_BADGE[coupon.status]
            const isPersonal = coupon.distributionType === "Personal"
            return (
              <div
                key={coupon.couponId}
                className="pm-card"
                style={{
                  padding: 16,
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 16,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", flex: "1 1 360px" }}>
                  <div
                    style={{
                      position: "relative",
                      width: 112,
                      height: 68,
                      borderRadius: 8,
                      overflow: "hidden",
                      border: "1px solid #E5E7EB",
                      background: "#F3F4F6",
                      flexShrink: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {coupon.bannerImageUrl ? (
                      <Image src={coupon.bannerImageUrl} alt={coupon.couponCode} fill unoptimized style={{ objectFit: "cover" }} />
                    ) : (
                      <span style={{ fontSize: 11, color: "#9CA3AF", fontWeight: 600 }}>No Banner</span>
                    )}
                  </div>

                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                      <span
                        style={{
                          fontFamily: "monospace",
                          fontSize: 16,
                          fontWeight: 800,
                          letterSpacing: "0.08em",
                          color: "#17191C",
                          background: "#FFF7ED",
                          border: "1px dashed #F36B12",
                          padding: "3px 10px",
                          borderRadius: 6,
                        }}
                      >
                        {coupon.couponCode}
                      </span>
                      <span style={{ fontSize: 14, fontWeight: 800, color: "#F36B12" }}>
                        {coupon.discountPercentage}% OFF
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          padding: "3px 9px",
                          borderRadius: 9999,
                          background: isPersonal ? "#F5F3FF" : "#FFF0E5",
                          color: isPersonal ? "#6D28D9" : "#D9570A",
                        }}
                      >
                        {isPersonal ? "Personal" : "Public"}
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          padding: "3px 9px",
                          borderRadius: 9999,
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                        }}
                      >
                        {coupon.status}
                      </span>
                    </div>

                    <div style={{ fontSize: 12.5, color: "#4B5563", display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
                      <span><strong>Start:</strong> {formatIstDisplay(coupon.validFrom)}</span>
                      <span><strong>Expiry:</strong> {formatIstDisplay(coupon.validTill)}</span>
                      {isPersonal ? (
                        <>
                          <span><strong>Invited:</strong> {coupon.totalInvited ?? 0}/{coupon.maxRecipients}</span>
                          <span><strong>Sent:</strong> {coupon.emailsSent ?? 0}</span>
                          <span><strong>Failed:</strong> {coupon.emailsFailed ?? 0}</span>
                          <span><strong>Redeemed:</strong> {coupon.couponsRedeemed ?? 0}</span>
                          <span><strong>Unused:</strong> {coupon.couponsUnused ?? 0}</span>
                        </>
                      ) : (
                        <span><strong>Redemptions:</strong> {coupon.usedCount ?? 0}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {isPersonal && (
                    <button
                      type="button"
                      className="pm-btn pm-btn-primary"
                      style={{ padding: "7px 14px", fontSize: 13 }}
                      onClick={() => loadRecipients(coupon)}
                    >
                      Manage Recipients
                    </button>
                  )}
                  <button
                    type="button"
                    className="pm-btn pm-btn-secondary"
                    style={{ padding: "7px 14px", fontSize: 13 }}
                    onClick={() => openEditForm(coupon)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="pm-btn pm-btn-secondary"
                    disabled={togglingId === coupon.couponId}
                    style={{
                      padding: "7px 14px",
                      fontSize: 13,
                      color: coupon.isEnabled ? "#DC2626" : "#059669",
                      borderColor: coupon.isEnabled ? "#FECACA" : "#A7F3D0",
                    }}
                    onClick={() => handleToggleEnabled(coupon)}
                  >
                    {togglingId === coupon.couponId
                      ? "Updating..."
                      : coupon.isEnabled
                      ? "Disable"
                      : "Enable"}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

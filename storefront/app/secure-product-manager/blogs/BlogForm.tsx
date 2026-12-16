"use client"

import { useState, useRef } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import type { Blog } from "@/lib/sheets"

interface BlogFormProps {
  mode: "add" | "edit"
  initial?: Partial<Blog>
}

export default function BlogForm({ mode, initial }: BlogFormProps) {
  const router = useRouter()

  const [title, setTitle] = useState(initial?.title ?? "")
  const [content, setContent] = useState(initial?.content ?? "")
  const [metaDescription, setMetaDescription] = useState(initial?.metaDescription ?? "")
  const [keywords, setKeywords] = useState(initial?.keywords ?? "")
  const [published, setPublished] = useState(initial?.published ?? false)

  // Image state
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? "")
  const [imagePublicId, setImagePublicId] = useState(initial?.imagePublicId ?? "")
  const [imagePreview, setImagePreview] = useState(initial?.imageUrl ?? "")
  const [imageUploading, setImageUploading] = useState(false)
  const [imageError, setImageError] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Submission state
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  const isValidPreview = (url?: string) =>
    !!url && (url.startsWith("http") || url.startsWith("/"))

  async function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    setImageError("")
    setImageUploading(true)

    try {
      const formData = new FormData()
      formData.append("file", file)
      formData.append("productId", "blog")
      formData.append("resourceType", "image")

      const res = await fetch("/api/product-manager/upload", {
        method: "POST",
        body: formData,
      })
      const data = await res.json()

      if (res.ok && data.media) {
        setImageUrl(data.media.url)
        setImagePublicId(data.media.publicId)
        setImagePreview(data.media.url)
      } else {
        setImageError(data.error || "Failed to upload image. Please try again.")
      }
    } catch {
      setImageError("Upload failed. Check your connection and try again.")
    } finally {
      setImageUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  function handleRemoveImage() {
    setImageUrl("")
    setImagePublicId("")
    setImagePreview("")
    setImageError("")
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return

    setError("")
    setSuccess("")

    if (!title.trim()) return setError("Blog title is required.")
    if (!content.trim()) return setError("Blog content is required.")

    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        content: content.trim(),
        metaDescription: metaDescription.trim(),
        keywords: keywords.trim(),
        imageUrl,
        imagePublicId,
        published,
      }

      let res: Response
      if (mode === "edit" && initial?.blogId) {
        res = await fetch(`/api/product-manager/blogs/${initial.blogId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      } else {
        res = await fetch("/api/product-manager/blogs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      }

      const data = await res.json()

      if (res.ok) {
        setSuccess(mode === "add" ? "Blog created successfully!" : "Blog updated successfully!")
        setTimeout(() => {
          router.push("/secure-product-manager/blogs")
          router.refresh()
        }, 1200)
      } else {
        setError(data.error || "Failed to save blog.")
      }
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      {/* Page Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 28,
        }}
      >
        <div>
          <h1 className="pm-page-title">
            {mode === "add" ? "Add New Blog" : "Edit Blog"}
          </h1>
          <p style={{ fontSize: 14, color: "#6B7280", marginTop: 4, marginBottom: 0 }}>
            {mode === "add"
              ? "Create a new blog post. Set to Draft to save without publishing."
              : "Update the blog post. Changes are saved immediately."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => router.push("/secure-product-manager/blogs")}
          className="pm-btn pm-btn-secondary"
        >
          ← Back to Blogs
        </button>
      </div>

      {/* Alert messages */}
      {error && <div className="pm-alert pm-alert-error" style={{ marginBottom: 20 }}>{error}</div>}
      {success && <div className="pm-alert pm-alert-success" style={{ marginBottom: 20 }}>{success}</div>}

      <div className="pm-form-grid">
        {/* Left column – content */}
        <div className="pm-card" style={{ padding: 26, display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Title */}
          <div className="pm-form-group">
            <label className="pm-label">
              Blog Title <span style={{ color: "#F36B12" }}>*</span>
            </label>
            <input
              type="text"
              className="pm-input"
              placeholder="Enter blog title…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={300}
              required
            />
          </div>

          {/* Meta Description */}
          <div className="pm-form-group">
            <label className="pm-label">Short Description / Meta</label>
            <textarea
              className="pm-input"
              placeholder="Brief description shown in blog listings (max 500 chars)…"
              value={metaDescription}
              onChange={(e) => setMetaDescription(e.target.value)}
              maxLength={500}
              rows={3}
              style={{ resize: "vertical" }}
            />
          </div>

          {/* Content */}
          <div className="pm-form-group">
            <label className="pm-label">
              Blog Content <span style={{ color: "#F36B12" }}>*</span>
            </label>
            <textarea
              className="pm-input"
              placeholder="Write the full blog content here. Use double line breaks for paragraphs…"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              rows={18}
              style={{ resize: "vertical", fontFamily: "monospace", fontSize: 14 }}
            />
            <p style={{ fontSize: 12, color: "#6B7280", marginTop: 6 }}>
              {content.length.toLocaleString()} / 50,000 characters. Use blank lines to separate paragraphs.
            </p>
          </div>

          {/* Keywords */}
          <div className="pm-form-group">
            <label className="pm-label">Keywords / Tags</label>
            <input
              type="text"
              className="pm-input"
              placeholder="e.g. home storage, vacuum bag, tips (comma separated)"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              maxLength={500}
            />
          </div>
        </div>

        {/* Right column – image + settings */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Blog Image Upload */}
          <div
            className="pm-card"
            style={{ padding: 20 }}
          >
            <label className="pm-label" style={{ marginBottom: 12, display: "block" }}>
              Blog Cover Image
            </label>

            {imageError && (
              <div className="pm-alert pm-alert-error" style={{ marginBottom: 12, fontSize: 13 }}>
                {imageError}
              </div>
            )}

            {/* Preview */}
            {isValidPreview(imagePreview) ? (
              <div style={{ position: "relative", marginBottom: 14 }}>
                <div
                  style={{
                    aspectRatio: "16/9",
                    borderRadius: 10,
                    overflow: "hidden",
                    position: "relative",
                    background: "#F3F4F6",
                    border: "1px solid #E5E7EB",
                  }}
                >
                  <Image
                    src={imagePreview}
                    alt="Blog cover preview"
                    fill
                    style={{ objectFit: "cover" }}
                    unoptimized
                  />
                </div>
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  style={{
                    position: "absolute",
                    top: 8,
                    right: 8,
                    background: "rgba(220,38,38,0.9)",
                    color: "#fff",
                    border: "none",
                    borderRadius: 6,
                    padding: "4px 10px",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Remove
                </button>
              </div>
            ) : (
              <div
                style={{
                  aspectRatio: "16/9",
                  borderRadius: 10,
                  border: "2px dashed #D1D5DB",
                  background: "#F9FAFB",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: 14,
                  gap: 8,
                  color: "#6B7280",
                }}
              >
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="1.5">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <polyline points="21 15 16 10 5 21" />
                </svg>
                <span style={{ fontSize: 13, fontWeight: 500 }}>No image selected</span>
              </div>
            )}

            {/* Upload button */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/webp"
              onChange={handleImageSelect}
              style={{ display: "none" }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={imageUploading}
              className="pm-btn pm-btn-secondary"
              style={{ width: "100%", justifyContent: "center" }}
            >
              {imageUploading ? (
                <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                  <span className="pm-spinner" style={{ width: 14, height: 14 }} />
                  Uploading…
                </span>
              ) : isValidPreview(imagePreview) ? (
                "Replace Image"
              ) : (
                "Upload Image"
              )}
            </button>
            <p style={{ fontSize: 11, color: "#6B7280", marginTop: 8, textAlign: "center" }}>
              JPG, PNG, WebP — max 10MB
            </p>
          </div>

          {/* Publish Settings */}
          <div className="pm-card" style={{ padding: 20 }}>
            <label className="pm-label" style={{ marginBottom: 12, display: "block" }}>
              Publication Status
            </label>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  cursor: "pointer",
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: `2px solid ${!published ? "#F36B12" : "#E5E7EB"}`,
                  background: !published ? "#FFF7F2" : "#FFFFFF",
                  transition: "all 0.15s ease",
                }}
              >
                <input
                  type="radio"
                  name="published"
                  checked={!published}
                  onChange={() => setPublished(false)}
                  style={{ accentColor: "#F36B12" }}
                />
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#17191C" }}>Draft</div>
                  <div style={{ fontSize: 12, color: "#6B7280" }}>Saved but not visible to customers</div>
                </div>
              </label>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  cursor: "pointer",
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: `2px solid ${published ? "#16A34A" : "#E5E7EB"}`,
                  background: published ? "#F0FDF4" : "#FFFFFF",
                  transition: "all 0.15s ease",
                }}
              >
                <input
                  type="radio"
                  name="published"
                  checked={published}
                  onChange={() => setPublished(true)}
                  style={{ accentColor: "#16A34A" }}
                />
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#17191C" }}>Published</div>
                  <div style={{ fontSize: 12, color: "#6B7280" }}>Visible on the customer blog page</div>
                </div>
              </label>
            </div>
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={saving || imageUploading}
            className="pm-btn pm-btn-primary"
            style={{ width: "100%", padding: "14px 20px", fontSize: 15 }}
          >
            {saving ? (
              <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                <span className="pm-spinner" style={{ width: 16, height: 16 }} />
                {mode === "add" ? "Creating…" : "Saving…"}
              </span>
            ) : mode === "add" ? (
              "Create Blog"
            ) : (
              "Save Changes"
            )}
          </button>
        </div>
      </div>
    </form>
  )
}

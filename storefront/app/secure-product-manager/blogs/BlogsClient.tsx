"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import Image from "next/image"
import type { Blog } from "@/lib/sheets"
import { buildPaginationMeta, type PaginationMeta } from "@/lib/pagination"
import PaginationControls from "@/components/PaginationControls"

export default function BlogsClient() {
  const [blogs, setBlogs] = useState<Blog[]>([])
  const [pagination, setPagination] = useState<PaginationMeta>(() => buildPaginationMeta(0, 1, 10))
  const [counts, setCounts] = useState({ all: 0, published: 0, draft: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Blog | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [toast, setToast] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | "published" | "draft">("all")

  const fetchBlogs = useCallback(
    async (targetPage = 1, status = statusFilter, search = searchQuery) => {
      setLoading(true)
      setError("")
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: "10",
          status,
        })
        if (search.trim()) params.set("search", search.trim())
        const res = await fetch(`/api/product-manager/blogs?${params.toString()}`, {
          cache: "no-store",
        })
        const data = await res.json()
        if (res.ok) {
          setBlogs(data.blogs || [])
          if (data.pagination) setPagination(data.pagination)
          if (data.counts) setCounts(data.counts)
        } else {
          setError(data.error || "Failed to load blogs")
        }
      } catch {
        setError("Network error. Please try again.")
      } finally {
        setLoading(false)
      }
    },
    [statusFilter, searchQuery]
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchBlogs(1, statusFilter, searchQuery)
    }, 200)
    return () => clearTimeout(timer)
  }, [statusFilter, searchQuery, fetchBlogs])

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(""), 3500)
  }

  async function handleTogglePublish(blog: Blog) {
    if (!blog.blogId) return
    setTogglingId(blog.blogId)
    try {
      const res = await fetch(`/api/product-manager/blogs/${blog.blogId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ published: !blog.published }),
      })
      const data = await res.json()
      if (res.ok) {
        setBlogs((prev) =>
          prev.map((b) =>
            b.blogId === blog.blogId ? { ...b, published: !blog.published } : b
          )
        )
        showToast(data.published ? "Blog published successfully!" : "Blog unpublished.")
      } else {
        showToast("Error: " + (data.error || "Failed to update status"))
      }
    } catch {
      showToast("Network error. Please try again.")
    } finally {
      setTogglingId(null)
    }
  }

  async function handleDelete(blog: Blog) {
    if (!blog.blogId) return
    setDeletingId(blog.blogId)
    setConfirmDelete(null)
    try {
      const res = await fetch(`/api/product-manager/blogs/${blog.blogId}`, {
        method: "DELETE",
      })
      const data = await res.json()
      if (res.ok) {
        setBlogs((prev) => prev.filter((b) => b.blogId !== blog.blogId))
        showToast("Blog deleted successfully.")
      } else {
        showToast("Error: " + (data.error || "Failed to delete blog"))
      }
    } catch {
      showToast("Network error. Please try again.")
    } finally {
      setDeletingId(null)
    }
  }

  const isValidImage = (url?: string) =>
    !!url && url !== "-" && (url.startsWith("http") || url.startsWith("/"))

  const publishedCount = counts.published
  const draftCount = counts.draft

  const filteredBlogs = blogs

  return (
    <div>
      {/* Toast */}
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
          <h1 className="pm-page-title">Blog Management</h1>
          <p style={{ fontSize: 14, color: "#6B7280", marginTop: 4, marginBottom: 0 }}>
            Manage blog posts. Published posts are visible to customers.
          </p>
        </div>
        <Link href="/secure-product-manager/blogs/add" className="pm-btn pm-btn-primary">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Add Blog
        </Link>
      </div>

      {/* Interactive Filter & Search Bar */}
      {!loading && !error && blogs.length > 0 && (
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
          {/* Status Filter Tabs */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {(
              [
                { key: "all", label: `All (${blogs.length})` },
                { key: "published", label: `Published (${publishedCount})` },
                { key: "draft", label: `Drafts (${draftCount})` },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`pm-btn ${active ? "pm-btn-primary" : "pm-btn-secondary"}`}
                  style={{
                    padding: "7px 14px",
                    fontSize: 13,
                    borderRadius: 9999,
                  }}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          {/* Search Input */}
          <div style={{ position: "relative", minWidth: 240, flex: "1 1 260px", maxWidth: 360 }}>
            <input
              type="text"
              placeholder="Search blogs by title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pm-input"
              style={{ paddingLeft: 36, paddingTop: 8, paddingBottom: 8, fontSize: 13.5 }}
            />
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#9CA3AF"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div style={{ textAlign: "center", padding: "60px 0", color: "#6B7280" }}>
          <div className="pm-spinner" />
          <p style={{ marginTop: 12 }}>Loading blogs…</p>
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div className="pm-alert pm-alert-error">
          {error}{" "}
          <button onClick={() => void fetchBlogs(pagination.page, statusFilter, searchQuery)} className="pm-btn pm-btn-secondary" style={{ marginLeft: 12, padding: "6px 12px", fontSize: 13 }}>
            Retry
          </button>
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && blogs.length === 0 && (
        <div
          className="pm-card"
          style={{
            textAlign: "center",
            padding: "64px 20px",
          }}
        >
          <svg
            width="52"
            height="52"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#9CA3AF"
            strokeWidth="1.5"
            style={{ marginBottom: 14 }}
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
          </svg>
          <p style={{ fontSize: 17, fontWeight: 600, color: "#4B5563", marginBottom: 16 }}>
            No blog posts yet.
          </p>
          <Link href="/secure-product-manager/blogs/add" className="pm-btn pm-btn-primary">
            Create Your First Blog
          </Link>
        </div>
      )}

      {/* Blog table */}
      {!loading && !error && blogs.length > 0 && (
        <div className="pm-card" style={{ overflowX: "auto" }}>
          {filteredBlogs.length === 0 ? (
            <div style={{ textAlign: "center", padding: "48px 20px", color: "#6B7280" }}>
              <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>No blogs match your filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("")
                  setStatusFilter("all")
                }}
                className="pm-btn pm-btn-secondary"
                style={{ padding: "7px 14px", fontSize: 13 }}
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <table className="pm-table">
              <thead>
                <tr>
                  <th>Image</th>
                  <th>Title</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBlogs.map((blog) => (
                  <tr key={blog.blogId || blog.slug}>
                    {/* Image */}
                    <td style={{ width: 92 }}>
                      <div
                        style={{
                          width: 72,
                          height: 50,
                          borderRadius: 8,
                          overflow: "hidden",
                          background: "#F3F4F6",
                          border: "1px solid #E5E7EB",
                          position: "relative",
                          flexShrink: 0,
                        }}
                      >
                        {isValidImage(blog.imageUrl) ? (
                          <Image
                            src={blog.imageUrl}
                            alt={blog.title}
                            fill
                            style={{ objectFit: "cover" }}
                            unoptimized
                          />
                        ) : (
                          <div
                            style={{
                              width: "100%",
                              height: "100%",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <svg
                              width="20"
                              height="20"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="#9CA3AF"
                              strokeWidth="1.5"
                            >
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                              <polyline points="14 2 14 8 20 8" />
                            </svg>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Title */}
                    <td>
                      <Link
                        href={`/secure-product-manager/blogs/edit/${blog.blogId}`}
                        style={{
                          fontWeight: 700,
                          fontSize: 14.5,
                          color: "#17191C",
                          textDecoration: "none",
                          display: "inline-block",
                        }}
                      >
                        {blog.title}
                      </Link>
                      {blog.metaDescription && (
                        <div
                          style={{
                            fontSize: 12.5,
                            color: "#6B7280",
                            marginTop: 4,
                            maxWidth: 380,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {blog.metaDescription}
                        </div>
                      )}
                    </td>

                    {/* Created date */}
                    <td style={{ whiteSpace: "nowrap" }}>
                      <span style={{ fontSize: 13, color: "#6B7280", fontWeight: 500 }}>
                        {blog.publishDate
                          ? new Date(blog.publishDate).toLocaleDateString("en-IN", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })
                          : "—"}
                      </span>
                    </td>

                    {/* Status */}
                    <td>
                      <span className={`pm-badge ${blog.published ? "pm-badge-active" : "pm-badge-inactive"}`}>
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: "50%",
                            background: blog.published ? "#10B981" : "#6B7280",
                          }}
                        />
                        {blog.published ? "Published" : "Draft"}
                      </span>
                    </td>

                    {/* Actions */}
                    <td>
                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                        {/* Publish toggle */}
                        <button
                          onClick={() => handleTogglePublish(blog)}
                          disabled={togglingId === blog.blogId}
                          className={`pm-btn ${blog.published ? "pm-btn-secondary" : "pm-btn-primary"}`}
                          style={{ fontSize: 12.5, padding: "6px 12px", minWidth: 88 }}
                          title={blog.published ? "Unpublish" : "Publish"}
                        >
                          {togglingId === blog.blogId
                            ? "..."
                            : blog.published
                            ? "Unpublish"
                            : "Publish"}
                        </button>

                        {/* Edit */}
                        <Link
                          href={`/secure-product-manager/blogs/edit/${blog.blogId}`}
                          className="pm-btn pm-btn-secondary"
                          style={{ fontSize: 12.5, padding: "6px 12px" }}
                        >
                          Edit
                        </Link>

                        {/* Delete */}
                        <button
                          onClick={() => setConfirmDelete(blog)}
                          disabled={deletingId === blog.blogId}
                          className="pm-btn pm-btn-danger"
                          style={{ fontSize: 12.5, padding: "6px 12px" }}
                        >
                          {deletingId === blog.blogId ? "..." : "Delete"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <PaginationControls
            pagination={pagination}
            loading={loading}
            itemLabel="blogs"
            onPageChange={(nextPage) => fetchBlogs(nextPage, statusFilter, searchQuery)}
          />
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(17, 24, 39, 0.55)",
            backdropFilter: "blur(4px)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            className="pm-card"
            style={{
              padding: 28,
              maxWidth: 440,
              width: "100%",
              boxShadow: "0 20px 45px rgba(0, 0, 0, 0.2)",
            }}
          >
            <h3 style={{ fontSize: 18, fontWeight: 800, color: "#17191C", marginBottom: 10 }}>
              Delete Blog?
            </h3>
            <p style={{ fontSize: 14, color: "#4B5563", lineHeight: 1.55, marginBottom: 24 }}>
              Permanently delete <strong style={{ color: "#17191C" }}>{confirmDelete.title}</strong>?
              The blog image will also be removed from media storage. This cannot be undone.
            </p>
            <div style={{ display: "flex", gap: 12 }}>
              <button
                onClick={() => handleDelete(confirmDelete)}
                className="pm-btn pm-btn-danger"
                style={{ flex: 1 }}
              >
                Yes, Delete
              </button>
              <button
                onClick={() => setConfirmDelete(null)}
                className="pm-btn pm-btn-secondary"
                style={{ flex: 1 }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

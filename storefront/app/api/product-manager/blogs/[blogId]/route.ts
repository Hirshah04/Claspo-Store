import { NextResponse } from "next/server"
import { z } from "zod"
import { getProductManagerSession } from "@/lib/pm-auth"
import { getBlogs, updateBlog, updateBlogPublished, deleteBlog, type Blog } from "@/lib/sheets"
import { deleteProductMedia } from "@/lib/cloudinary"
import { revalidatePath } from "next/cache"
import { stripEmoji } from "@/lib/sanitize"

const updateBlogSchema = z.object({
  title: z.string().trim().min(2).max(300).transform(stripEmoji).optional(),
  content: z.string().trim().min(10).max(50000).optional(),
  keywords: z.string().trim().max(500).optional(),
  metaDescription: z.string().trim().max(500).optional(),
  imageUrl: z.string().trim().max(1000).optional(),
  imagePublicId: z.string().trim().max(500).optional(),
  published: z.boolean().optional(),
})

/** Shared helper: find blog row by blogId */
async function findBlog(blogId: string) {
  const all = await getBlogs(false)
  return all.find((b) => b.blogId === blogId || b.slug === blogId) ?? null
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ blogId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { blogId } = await params
  const blog = await findBlog(blogId)
  if (!blog) return NextResponse.json({ error: "Blog not found" }, { status: 404 })

  return NextResponse.json({ blog })
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ blogId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { blogId } = await params

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = updateBlogSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid blog data" },
        { status: 400 }
      )
    }

    const blog = await findBlog(blogId)
    if (!blog || blog.rowIndex === undefined) {
      return NextResponse.json({ error: "Blog not found" }, { status: 404 })
    }

    // If a new image was uploaded and old image exists, delete old Cloudinary asset
    if (
      parsed.data.imagePublicId &&
      blog.imagePublicId &&
      parsed.data.imagePublicId !== blog.imagePublicId
    ) {
      await deleteProductMedia(blog.imagePublicId, "image").catch(() => {})
    }

    // Update slug if title changed
    const updates: Partial<Blog> = { ...parsed.data }
    if (updates.title) {
      updates.slug = updates.title
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 100)
    }

    await updateBlog(blog.rowIndex, updates)

    revalidatePath("/")
    revalidatePath("/blog")
    revalidatePath(`/blog/${blog.slug}`)
    if (updates.slug && updates.slug !== blog.slug) {
      revalidatePath(`/blog/${updates.slug}`)
    }
    revalidatePath("/api/blogs")
    revalidatePath("/secure-product-manager/blogs")

    return NextResponse.json({ success: true })
  } catch (err: any) {
    console.error("[PM] PUT /api/product-manager/blogs/[blogId]:", err)
    return NextResponse.json({ error: err.message || "Failed to update blog" }, { status: 500 })
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ blogId: string }> }
) {
  // PATCH is used to toggle published status only
  const session = await getProductManagerSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { blogId } = await params

  try {
    const body = await request.json().catch(() => ({}))
    if (typeof body.published !== "boolean") {
      return NextResponse.json({ error: "Missing 'published' boolean field" }, { status: 400 })
    }

    const blog = await findBlog(blogId)
    if (!blog || blog.rowIndex === undefined) {
      return NextResponse.json({ error: "Blog not found" }, { status: 404 })
    }

    await updateBlogPublished(blog.rowIndex, body.published)

    revalidatePath("/")
    revalidatePath("/blog")
    revalidatePath(`/blog/${blog.slug}`)
    revalidatePath("/api/blogs")
    revalidatePath("/secure-product-manager/blogs")

    return NextResponse.json({ success: true, published: body.published })
  } catch (err: any) {
    console.error("[PM] PATCH /api/product-manager/blogs/[blogId]:", err)
    return NextResponse.json({ error: err.message || "Failed to update status" }, { status: 500 })
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ blogId: string }> }
) {
  const session = await getProductManagerSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { blogId } = await params

  try {
    const blog = await findBlog(blogId)
    if (!blog || blog.rowIndex === undefined) {
      return NextResponse.json({ error: "Blog not found" }, { status: 404 })
    }

    // Delete from Sheets first
    await deleteBlog(blog.rowIndex)

    // Delete Cloudinary image only after successful database deletion
    if (blog.imagePublicId) {
      await deleteProductMedia(blog.imagePublicId, "image").catch(() => {})
    }

    revalidatePath("/")
    revalidatePath("/blog")
    revalidatePath(`/blog/${blog.slug}`)
    revalidatePath("/api/blogs")
    revalidatePath("/secure-product-manager/blogs")

    return NextResponse.json({ success: true })
  } catch (err: any) {
    console.error("[PM] DELETE /api/product-manager/blogs/[blogId]:", err)
    return NextResponse.json({ error: err.message || "Failed to delete blog" }, { status: 500 })
  }
}

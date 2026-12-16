import { NextResponse } from "next/server"
import { z } from "zod"
import { getProductManagerSession } from "@/lib/pm-auth"
import { getBlogs, appendBlog } from "@/lib/sheets"
import { revalidatePath } from "next/cache"
import { stripEmoji } from "@/lib/sanitize"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"

const createBlogSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(300).transform(stripEmoji),
  content: z.string().trim().min(10, "Content must be at least 10 characters").max(50000),
  keywords: z.string().trim().max(500).optional().default(""),
  metaDescription: z.string().trim().max(500).optional().default(""),
  imageUrl: z.string().trim().max(1000).optional().default(""),
  imagePublicId: z.string().trim().max(500).optional().default(""),
  published: z.boolean().optional().default(false),
})

export async function GET(request: Request) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const { page, limit } = parsePaginationParams(searchParams, 10)
    const statusFilter = searchParams.get("status")?.trim().toLowerCase() || "all"
    const search = searchParams.get("search")?.trim().toLowerCase() || ""

    // Get ALL blogs (including drafts) for the management portal
    const allBlogs = sortByDateDesc(await getBlogs(false), (b) => b.createdAt || b.publishDate)
    const publishedCount = allBlogs.filter((b) => b.published).length
    const counts = {
      all: allBlogs.length,
      published: publishedCount,
      draft: allBlogs.length - publishedCount,
    }

    let filtered = allBlogs
    if (statusFilter === "published") {
      filtered = filtered.filter((b) => b.published)
    } else if (statusFilter === "draft") {
      filtered = filtered.filter((b) => !b.published)
    }

    if (search) {
      filtered = filtered.filter(
        (b) =>
          b.title.toLowerCase().includes(search) ||
          b.keywords.toLowerCase().includes(search) ||
          b.slug.toLowerCase().includes(search)
      )
    }

    const { items: paginated, pagination } = paginateItems(filtered, page, limit)
    return NextResponse.json({ blogs: paginated, pagination, counts })
  } catch (err: any) {
    console.error("[PM] GET /api/product-manager/blogs:", err)
    return NextResponse.json({ error: "Failed to fetch blogs" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const session = await getProductManagerSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = createBlogSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid blog data" },
        { status: 400 }
      )
    }

    const { title, content, keywords, metaDescription, imageUrl, imagePublicId, published } =
      parsed.data

    // Generate slug from title
    const slug = title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 100)

    const now = new Date().toISOString()

    const blog = await appendBlog({
      blogId: `blog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title,
      content,
      keywords,
      metaDescription,
      imageUrl,
      imagePublicId,
      slug,
      published,
      publishDate: now.split("T")[0],
      createdAt: now,
      updatedAt: now,
    })

    revalidatePath("/")
    revalidatePath("/blog")
    revalidatePath(`/blog/${slug}`)
    revalidatePath("/api/blogs")
    revalidatePath("/secure-product-manager/blogs")

    return NextResponse.json({ success: true, blog }, { status: 201 })
  } catch (err: any) {
    console.error("[PM] POST /api/product-manager/blogs:", err)
    return NextResponse.json({ error: err.message || "Failed to create blog" }, { status: 500 })
  }
}

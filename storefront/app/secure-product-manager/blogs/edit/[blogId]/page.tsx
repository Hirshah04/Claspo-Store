import { getProductManagerSession } from "@/lib/pm-auth"
import { redirect, notFound } from "next/navigation"
import { getBlogs } from "@/lib/sheets"
import BlogForm from "../../BlogForm"

export const metadata = {
  title: "Edit Blog – CLASPO Product Manager",
}

export default async function EditBlogPage({
  params,
}: {
  params: Promise<{ blogId: string }>
}) {
  const session = await getProductManagerSession()
  if (!session) {
    redirect("/secure-product-login?error=unauthorized")
  }

  const { blogId } = await params
  const allBlogs = await getBlogs(false)
  const blog = allBlogs.find(
    (b) => b.blogId === blogId || b.slug === blogId || String(b.rowIndex) === blogId
  )

  if (!blog) {
    notFound()
  }

  return <BlogForm mode="edit" initial={blog} />
}

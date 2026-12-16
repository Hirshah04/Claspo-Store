import { NextResponse } from "next/server"
import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { uploadProductMedia } from "@/lib/cloudinary"

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"]
const MAX_IMAGE_SIZE = 5 * 1024 * 1024 // 5MB

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 })
  }

  try {
    const formData = await request.formData()
    const file = formData.get("file") as File | null
    if (!file) {
      return NextResponse.json({ error: "No image uploaded" }, { status: 400 })
    }

    const mimeType = (file.type || "").toLowerCase()
    const ext = (file.name || "").split(".").pop()?.toLowerCase() || ""
    const isImage =
      ALLOWED_IMAGE_TYPES.includes(mimeType) ||
      (!mimeType && ["jpg", "jpeg", "png", "webp"].includes(ext))

    if (!isImage) {
      return NextResponse.json(
        { error: "Only JPG, PNG, and WebP images are supported." },
        { status: 400 }
      )
    }

    if (file.size > MAX_IMAGE_SIZE) {
      return NextResponse.json(
        { error: "Image size must be 5MB or less." },
        { status: 400 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const result = await uploadProductMedia(buffer, {
      productId: "customer_returns",
      resourceType: "image",
      fileName: file.name,
    })

    return NextResponse.json({
      success: true,
      url: result.secureUrl,
    })
  } catch (err: any) {
    console.error("Customer return image upload failed:", err)
    return NextResponse.json({ error: "Failed to upload image." }, { status: 500 })
  }
}

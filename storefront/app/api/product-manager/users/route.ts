import crypto from "crypto"
import bcrypt from "bcryptjs"
import { NextResponse } from "next/server"
import { z } from "zod"
import { requirePMSession } from "@/lib/pm-auth"
import { parsePMRoles, serializePMRoles, type PMRole } from "@/lib/pm-roles"
import { getAllProductManagers, getProductManagerByEmail, upsertProductManager } from "@/lib/sheets"

const roleEnum = z.enum([
  "super_admin",
  "order_status_manager",
  "return_cancel_manager",
  "refund_manager",
  "product_inventory_manager",
  "marketing_content_manager",
])

const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  roles: z.array(roleEnum).min(1, "Select at least one role."),
  isActive: z.boolean().optional().default(true),
})

function sanitizeManager(m: Awaited<ReturnType<typeof getAllProductManagers>>[number]) {
  return {
    managerId: m.managerId,
    email: m.email,
    roles: parsePMRoles(m.role),
    isActive: m.isActive,
    tokenVersion: m.tokenVersion,
    lastLoginAt: m.lastLoginAt,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  }
}

export async function GET() {
  const { errorResponse } = await requirePMSession(["super_admin"])
  if (errorResponse) return errorResponse

  const managers = await getAllProductManagers()
  return NextResponse.json({
    users: managers.map(sanitizeManager),
  })
}

export async function POST(request: Request) {
  const { errorResponse } = await requirePMSession(["super_admin"])
  if (errorResponse) return errorResponse

  try {
    const body = await request.json()
    const parsed = createUserSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      )
    }

    const { email, password, roles, isActive } = parsed.data
    const existing = await getProductManagerByEmail(email)
    if (existing) {
      return NextResponse.json(
        { error: "An admin/staff account with this email already exists." },
        { status: 409 }
      )
    }

    const passwordHash = await bcrypt.hash(password, 10)
    const now = new Date().toISOString()
    const created = await upsertProductManager({
      managerId: `pm_${crypto.randomBytes(5).toString("hex")}`,
      email,
      passwordHash,
      role: serializePMRoles(roles as PMRole[]),
      isActive,
      tokenVersion: 1,
      lastLoginAt: "",
      createdAt: now,
      updatedAt: now,
    })

    return NextResponse.json(
      {
        success: true,
        user: {
          managerId: created.managerId,
          email: created.email,
          roles: parsePMRoles(created.role),
          isActive: created.isActive,
          tokenVersion: created.tokenVersion,
          lastLoginAt: created.lastLoginAt,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
        },
      },
      { status: 201 }
    )
  } catch (err) {
    console.error("Failed to create admin user:", err)
    return NextResponse.json({ error: "Failed to create user account." }, { status: 500 })
  }
}

import bcrypt from "bcryptjs"
import { NextResponse } from "next/server"
import { z } from "zod"
import { requirePMSession } from "@/lib/pm-auth"
import { parsePMRoles, serializePMRoles, type PMRole } from "@/lib/pm-roles"
import { getAllProductManagers, updateProductManager } from "@/lib/sheets"

const roleEnum = z.enum([
  "super_admin",
  "order_status_manager",
  "return_cancel_manager",
  "refund_manager",
  "product_inventory_manager",
  "marketing_content_manager",
])

const updateUserSchema = z.object({
  roles: z.array(roleEnum).min(1, "Select at least one role.").optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128).optional(),
  forceLogout: z.boolean().optional(),
})

export async function PATCH(
  request: Request,
  context: { params: Promise<{ managerId: string }> }
) {
  const { session, errorResponse } = await requirePMSession(["super_admin"])
  if (errorResponse) return errorResponse

  try {
    const { managerId } = await context.params
    const body = await request.json()
    const parsed = updateUserSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      )
    }

    const managers = await getAllProductManagers()
    const target = managers.find((m) => m.managerId === managerId)
    if (!target) {
      return NextResponse.json({ error: "User account not found." }, { status: 404 })
    }

    const isSelf = target.managerId === session.managerId
    if (isSelf && parsed.data.isActive === false) {
      return NextResponse.json(
        { error: "You cannot deactivate your own active Main Admin account." },
        { status: 400 }
      )
    }
    if (isSelf && parsed.data.roles && !parsed.data.roles.includes("super_admin")) {
      return NextResponse.json(
        { error: "You cannot remove Main Admin access from your own account." },
        { status: 400 }
      )
    }

    const updates: Parameters<typeof updateProductManager>[1] = {}
    let shouldBumpToken = Boolean(parsed.data.forceLogout)

    if (parsed.data.roles) {
      const serialized = serializePMRoles(parsed.data.roles as PMRole[])
      if (serialized !== target.role) {
        updates.role = serialized
        shouldBumpToken = true
      }
    }

    if (typeof parsed.data.isActive === "boolean" && parsed.data.isActive !== target.isActive) {
      updates.isActive = parsed.data.isActive
      if (!parsed.data.isActive) {
        shouldBumpToken = true
      }
    }

    if (parsed.data.password) {
      updates.passwordHash = await bcrypt.hash(parsed.data.password, 10)
      shouldBumpToken = true
    }

    if (shouldBumpToken && !isSelf) {
      updates.tokenVersion = (target.tokenVersion || 1) + 1
    }

    if (Object.keys(updates).length > 0) {
      await updateProductManager(managerId, updates)
    }

    const updatedRoles = updates.role ? parsePMRoles(updates.role) : parsePMRoles(target.role)

    return NextResponse.json({
      success: true,
      user: {
        managerId: target.managerId,
        email: target.email,
        roles: updatedRoles,
        isActive: updates.isActive ?? target.isActive,
        tokenVersion: updates.tokenVersion ?? target.tokenVersion,
        lastLoginAt: target.lastLoginAt,
        createdAt: target.createdAt,
        updatedAt: new Date().toISOString(),
      },
    })
  } catch (err) {
    console.error("Failed to update admin user:", err)
    return NextResponse.json({ error: "Failed to update user account." }, { status: 500 })
  }
}

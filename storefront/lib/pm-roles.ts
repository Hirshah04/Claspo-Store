export type PMRole =
  | "super_admin"
  | "order_status_manager"
  | "return_cancel_manager"
  | "refund_manager"
  | "product_inventory_manager"
  | "marketing_content_manager"

export interface PMRoleDefinition {
  id: PMRole
  label: string
  shortLabel: string
  description: string
}

export const PM_ROLE_DEFINITIONS: PMRoleDefinition[] = [
  {
    id: "super_admin",
    label: "Main Admin (Full Access)",
    shortLabel: "Main Admin",
    description: "Full access to all portal modules, user accounts, and role assignments.",
  },
  {
    id: "order_status_manager",
    label: "Order Status Manager",
    shortLabel: "Order Status",
    description: "Accept orders and update order status (Packing, Ready to Ship, Shipping, Collected).",
  },
  {
    id: "return_cancel_manager",
    label: "Return & Cancellation Manager",
    shortLabel: "Returns & Cancellations",
    description: "Review, approve, or reject customer return and cancellation requests & shipments.",
  },
  {
    id: "refund_manager",
    label: "Refund & Credit Manager",
    shortLabel: "Refunds",
    description: "Manage cancelled/returned product refund status and approve wallet/payment refunds.",
  },
  {
    id: "product_inventory_manager",
    label: "Products, Inventory & Reviews Manager",
    shortLabel: "Products & Reviews",
    description: "Manage products, stock inventory, and customer reviews.",
  },
  {
    id: "marketing_content_manager",
    label: "Blogs & Coupons Manager",
    shortLabel: "Blogs & Coupons",
    description: "Manage blog posts and discount coupons.",
  },
]

const VALID_ROLES = new Set<PMRole>(PM_ROLE_DEFINITIONS.map((r) => r.id))

/**
 * Parse comma-separated roles from Google Sheets.
 * Legacy `"product_manager"` automatically maps to `["super_admin"]`.
 */
export function parsePMRoles(raw: string | undefined | null): PMRole[] {
  const cleaned = String(raw ?? "").trim().toLowerCase()
  if (!cleaned) return []
  if (cleaned === "product_manager") return ["super_admin"]

  const parts = cleaned
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)

  const roles: PMRole[] = []
  for (const part of parts) {
    if (part === "product_manager") {
      if (!roles.includes("super_admin")) roles.push("super_admin")
    } else if (part === "catalog_manager") {
      if (!roles.includes("product_inventory_manager")) roles.push("product_inventory_manager")
      if (!roles.includes("marketing_content_manager")) roles.push("marketing_content_manager")
    } else if (VALID_ROLES.has(part as PMRole) && !roles.includes(part as PMRole)) {
      roles.push(part as PMRole)
    }
  }
  return roles
}

export function serializePMRoles(roles: PMRole[]): string {
  const unique = Array.from(new Set(roles.filter((r) => VALID_ROLES.has(r))))
  if (unique.includes("super_admin")) return "super_admin"
  return unique.join(",")
}

export function hasPMRole(
  userRoles: readonly PMRole[] | undefined,
  allowedRoles: readonly PMRole[]
): boolean {
  if (!userRoles || userRoles.length === 0) return false
  if (userRoles.includes("super_admin")) return true
  return allowedRoles.some((r) => userRoles.includes(r))
}

export function getPMRoleLabel(role: PMRole): string {
  return PM_ROLE_DEFINITIONS.find((d) => d.id === role)?.shortLabel ?? role
}

export function canAccessPMPath(userRoles: readonly PMRole[] | undefined, pathname: string): boolean {
  if (!userRoles || userRoles.length === 0) return false
  if (userRoles.includes("super_admin")) return true

  if (pathname === "/secure-product-manager" || pathname === "/secure-product-manager/notifications") {
    return true
  }
  if (pathname.startsWith("/secure-product-manager/users")) {
    return false
  }
  if (
    pathname.startsWith("/secure-product-manager/order-tracking") ||
    pathname.startsWith("/secure-product-manager/orders")
  ) {
    return hasPMRole(userRoles, ["order_status_manager", "return_cancel_manager", "refund_manager"])
  }
  if (
    pathname.startsWith("/secure-product-manager/returns") ||
    pathname.startsWith("/secure-product-manager/cancel-orders")
  ) {
    return hasPMRole(userRoles, ["return_cancel_manager", "refund_manager"])
  }
  if (
    pathname.startsWith("/secure-product-manager/products") ||
    pathname.startsWith("/secure-product-manager/reviews")
  ) {
    return hasPMRole(userRoles, ["product_inventory_manager"])
  }
  if (
    pathname.startsWith("/secure-product-manager/blogs") ||
    pathname.startsWith("/secure-product-manager/coupons")
  ) {
    return hasPMRole(userRoles, ["marketing_content_manager"])
  }
  return false
}

export function canAccessPMApiPath(userRoles: readonly PMRole[] | undefined, pathname: string): boolean {
  if (!userRoles || userRoles.length === 0) return false
  if (userRoles.includes("super_admin")) return true

  if (
    pathname.startsWith("/api/product-manager/auth/") ||
    pathname.startsWith("/api/product-manager/notifications") ||
    pathname.startsWith("/api/product-manager/analytics")
  ) {
    return true
  }
  if (pathname.startsWith("/api/product-manager/users")) {
    return false
  }
  if (pathname.startsWith("/api/product-manager/orders")) {
    return hasPMRole(userRoles, ["order_status_manager", "return_cancel_manager", "refund_manager"])
  }
  if (
    pathname.startsWith("/api/product-manager/returns") ||
    pathname.startsWith("/api/product-manager/cancel-orders")
  ) {
    return hasPMRole(userRoles, ["return_cancel_manager", "refund_manager"])
  }
  if (
    pathname.startsWith("/api/product-manager/products") ||
    pathname.startsWith("/api/product-manager/reviews")
  ) {
    return hasPMRole(userRoles, ["product_inventory_manager"])
  }
  if (
    pathname.startsWith("/api/product-manager/blogs") ||
    pathname.startsWith("/api/product-manager/coupons")
  ) {
    return hasPMRole(userRoles, ["marketing_content_manager"])
  }
  if (
    pathname.startsWith("/api/product-manager/upload") ||
    pathname.startsWith("/api/product-manager/media")
  ) {
    return hasPMRole(userRoles, ["product_inventory_manager", "marketing_content_manager"])
  }
  return false
}

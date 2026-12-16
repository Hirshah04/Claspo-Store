/**
 * @file lib/shipping.ts
 * @description Centralized business logic and constants for shipping calculations.
 */

/**
 * Free shipping threshold: Orders with merchandise subtotal of ₹899 or above
 * qualify for free shipping.
 * - Subtotal < 899 -> Standard Delhivery shipping charge applies.
 * - Subtotal >= 899 -> Free shipping (₹0).
 */
export const FREE_SHIPPING_THRESHOLD = 899

export function isEligibleForFreeShipping(subtotal: number): boolean {
  return typeof subtotal === "number" && subtotal >= FREE_SHIPPING_THRESHOLD
}

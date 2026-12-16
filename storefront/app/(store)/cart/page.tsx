import type { Metadata } from "next"
import CartClient from "./CartClient"

export const metadata: Metadata = {
  title: "Shopping Cart",
  description: "Review your selected CLASPO products before proceeding to checkout.",
  robots: { index: false },
}

export default function CartPage() {
  return <CartClient />
}

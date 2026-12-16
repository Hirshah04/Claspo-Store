import { redirect } from "next/navigation"

export const metadata = {
  title: "Orders – CLASPO Product Manager",
}

export default function OrdersPage() {
  redirect("/secure-product-manager/order-tracking")
}

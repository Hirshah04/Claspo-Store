import { redirect } from "next/navigation"
import { getProductManagerSession } from "@/lib/pm-auth"
import { hasPMRole } from "@/lib/pm-roles"
import CancelOrdersClient from "./CancelOrdersClient"

export const metadata = {
  title: "Cancel Orders | CLASPO Product Management",
}

export default async function ManagerCancelOrdersPage() {
  const session = await getProductManagerSession()
  if (!session || !hasPMRole(session.roles, ["return_cancel_manager", "refund_manager"])) {
    redirect("/secure-product-manager")
  }
  return <CancelOrdersClient userRoles={session.roles} />
}

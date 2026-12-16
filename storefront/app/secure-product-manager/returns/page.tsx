import { redirect } from "next/navigation"
import { getProductManagerSession } from "@/lib/pm-auth"
import { hasPMRole } from "@/lib/pm-roles"
import ReturnsClient from "./ReturnsClient"

export const metadata = {
  title: "Return Orders | CLASPO Product Management",
}

export default async function ManagerReturnsPage() {
  const session = await getProductManagerSession()
  if (!session || !hasPMRole(session.roles, ["return_cancel_manager", "refund_manager"])) {
    redirect("/secure-product-manager")
  }
  return <ReturnsClient userRoles={session.roles} />
}

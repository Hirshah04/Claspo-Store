import { redirect } from "next/navigation"
import { getProductManagerSession } from "@/lib/pm-auth"
import { hasPMRole } from "@/lib/pm-roles"
import UsersClient from "./UsersClient"

export const metadata = {
  title: "Users & Roles | CLASPO Admin Portal",
}

export default async function AdminUsersPage() {
  const session = await getProductManagerSession()
  if (!session || !hasPMRole(session.roles, ["super_admin"])) {
    redirect("/secure-product-manager")
  }

  return <UsersClient currentManagerId={session.managerId} />
}

import { NextResponse } from "next/server"
import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { getCustomerWalletSummary, getUserByEmail } from "@/lib/sheets"
import { paginateItems, parsePaginationParams, sortByDateDesc } from "@/lib/pagination"

export async function GET(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const { page, limit } = parsePaginationParams(searchParams, 10)
    const user = await getUserByEmail(session.user.email)
    const customerId = user?.userId || session.user.email.toLowerCase()
    const summary = await getCustomerWalletSummary(customerId)
    const sortedTx = sortByDateDesc(summary.transactions, (t) => t.createdAt)
    const { items: transactions, pagination } = paginateItems(sortedTx, page, limit)
    return NextResponse.json({
      ...summary,
      transactions,
      pagination,
    })
  } catch (err: any) {
    console.error("Failed to fetch wallet summary:", err)
    return NextResponse.json({ error: "Unable to load CLASPO Wallet." }, { status: 500 })
  }
}

import type { Metadata } from "next"
import WalletClient from "./WalletClient"

export const metadata: Metadata = {
  title: "CLASPO Wallet",
  description: "View your CLASPO Wallet balance, credits, debits, and transaction history.",
  robots: { index: false },
}

export default function WalletPage() {
  return <WalletClient />
}

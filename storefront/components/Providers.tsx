"use client"

import { SessionProvider } from "next-auth/react"
import { CartProvider } from "@/context/cart-context"
import { WishlistProvider } from "@/context/wishlist-context"
import { ConsentProvider } from "@/context/consent-context"
import CookieConsent from "@/components/CookieConsent"
import Analytics from "@/components/Analytics"

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <CartProvider>
        <WishlistProvider>
          <ConsentProvider>
            {children}
            <CookieConsent />
            <Analytics />
          </ConsentProvider>
        </WishlistProvider>
      </CartProvider>
    </SessionProvider>
  )
}

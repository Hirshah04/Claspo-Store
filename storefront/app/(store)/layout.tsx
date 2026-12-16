import Header from "@/components/Header"
import Footer from "@/components/Footer"
import RevealObserver from "@/components/RevealObserver"
import NewsletterPopup from "@/components/NewsletterPopup"
import StoreNavigationTracker from "@/components/StoreNavigationTracker"
import { Suspense } from "react"

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <StoreNavigationTracker />
      </Suspense>
      <Header />
      <main>{children}</main>
      <Footer />
      <NewsletterPopup />
      <RevealObserver />
    </>
  )
}
// Force Fast Refresh again again

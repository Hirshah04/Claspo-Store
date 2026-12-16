import type { Metadata } from "next"
import ContactClient from "./ContactClient"

export const metadata: Metadata = {
  title: "Contact Us | CLASPO — Smart Home Solutions",
  description:
    "Get in touch with CLASPO for product inquiries, customer support, or order assistance. We respond within 1–2 business days.",
}

export const dynamic = "force-dynamic"

export default function ContactPage() {
  const turnstileSiteKey = (
    process.env.TURNSTILE_SITE_KEY ||
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
    ""
  ).trim()

  return <ContactClient turnstileSiteKey={turnstileSiteKey} />
}

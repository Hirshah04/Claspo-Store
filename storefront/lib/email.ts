/**
 * @file lib/email.ts
 * @description Email utility functions for the Client Store.
 *   Configures a reusable Nodemailer transporter using a Gmail App Password
 *   and exports functions to send order status updates, order confirmations,
 *   and replies to customer inquiries. All templates are inline HTML.
 *
 * @owner Heet-P
 * @lastModified May 16, 2026
 */

import nodemailer from "nodemailer"
import { generateInvoicePdf } from "./pdf"

// Escapes HTML special characters to prevent XSS in email templates.
// Must be applied to every user-supplied or database-sourced string
// before interpolation into HTML strings.
function escapeHtml(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
}

// ── Nodemailer Transporter Configuration ──────────────────────────────────────
// Uses standard SMTP over TLS (port 465) via Gmail. Ensure you have
// GMAIL_USER and GMAIL_APP_PASSWORD correctly set in .env.local.
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true, // true for port 465, false for other ports
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
})

const STATUS_ICONS: Record<string, string> = {
  Processing:  "⏳",
  Packed:      "📦",
  Shipped:     "🚚",
  "In Transit":"✈️",
  Delivered:   "✅",
  Cancelled:   "❌",
}

// ── Common Styling Helpers ───────────────────────────────────────────────────
// These objects contain CSS style strings used across all email templates
// to maintain a consistent dark-theme UI in the inbox.
const theme = {
  bg: "#131310",
  bgCard: "#1c1c18",
  bgSub: "#252520",
  text: "#fcf9f2",
  textM: "#e5e2db",
  textSub: "#737874",
  bd: "#2a2a24",
  acc: "#4ae183", // The brand's signature green
}

const STATUS_COLORS: Record<string, string> = {
  Processing:  "#f59e0b",
  Packed:      "#8b5cf6",
  Shipped:     "#2563eb",
  "In Transit":"#0891b2",
  Delivered:   "#16a34a",
  Cancelled:   "#ef4444",
}

export async function sendOrderStatusEmail({
  to,
  customerName,
  orderId,
  product,
  status,
  comments,
}: {
  to: string
  customerName: string
  orderId: string
  product: string
  status: string
  comments?: string
}) {
  const icon = STATUS_ICONS[status] ?? "📋"
  const color = STATUS_COLORS[status] ?? "#2563eb"
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  // Escaped aliases — applied to every user-sourced or admin-sourced string
  // before interpolation into HTML to prevent XSS in email clients.
  const eName     = escapeHtml(customerName)
  const eOrderId  = escapeHtml(orderId)
  const eProduct  = escapeHtml(product)
  const eStatus   = escapeHtml(status)
  const eComments = comments != null ? escapeHtml(comments) : undefined
  const eTo       = escapeHtml(to)
  const eFromName = escapeHtml(fromName)

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Order Update</title></head>
<body style="margin:0;padding:0;background:#131310;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#131310;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#1c1c18;border-radius:16px;overflow:hidden;border:1px solid #2a2a24;">

        <!-- Header -->
        <tr><td style="background:#1c1c18;padding:36px 40px;text-align:center;border-bottom:1px solid #2a2a24;">
          <div style="font-size:40px;margin-bottom:12px;">${icon}</div>
          <h1 style="margin:0;color:#fcf9f2;font-size:22px;font-weight:800;letter-spacing:-0.02em;">Order Status Update</h1>
          <p style="margin:8px 0 0;color:#737874;font-size:14px;">${eFromName}</p>
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:36px 40px;">
          <p style="color:#e5e2db;font-size:16px;margin:0 0 24px;">Hi <strong style="color:#fcf9f2;">${eName}</strong>,</p>
          <p style="color:#737874;font-size:14px;margin:0 0 28px;line-height:1.6;">
            Your order has been updated. Here are the latest details:
          </p>

          <!-- Status Badge -->
          <div style="text-align:center;margin-bottom:32px;">
            <span style="display:inline-block;padding:10px 24px;border-radius:999px;font-size:16px;font-weight:800;background:${color}18;color:${color};border:1px solid ${color}33;">
              ${icon} ${eStatus}
            </span>
          </div>

          <!-- Order Details -->
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#252520;border-radius:12px;overflow:hidden;margin-bottom:24px;">
            <tr style="border-bottom:1px solid #2a2a24;">
              <td style="padding:14px 18px;color:#737874;font-size:13px;width:120px;">Order ID</td>
              <td style="padding:14px 18px;color:#4ae183;font-size:13px;font-family:monospace;font-weight:700;">${eOrderId}</td>
            </tr>
            <tr style="border-bottom:1px solid #2a2a24;">
              <td style="padding:14px 18px;color:#737874;font-size:13px;">Product</td>
              <td style="padding:14px 18px;color:#fcf9f2;font-size:13px;">${eProduct}</td>
            </tr>
            <tr>
              <td style="padding:14px 18px;color:#737874;font-size:13px;">Status</td>
              <td style="padding:14px 18px;color:${color};font-size:13px;font-weight:700;">${eStatus}</td>
            </tr>
          </table>

          ${eComments ? `
          <!-- Comment -->
          <div style="background:${color}10;border:1px solid ${color}20;border-radius:10px;padding:16px 20px;margin-bottom:24px;">
            <p style="margin:0 0 6px;color:${color};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">Update from our team</p>
            <p style="margin:0;color:#e5e2db;font-size:14px;line-height:1.6;">${eComments}</p>
          </div>
          ` : ""}

          <!-- CTA -->
          <div style="text-align:center;margin-top:32px;">
            <a href="${storeUrl}/track-order" style="display:inline-block;padding:14px 28px;background:#4ae183;color:#131310;text-decoration:none;border-radius:10px;font-size:15px;font-weight:700;">
              Track Your Order →
            </a>
          </div>
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:24px 40px;border-top:1px solid #2a2a24;text-align:center;">
          <p style="margin:0;color:#737874;font-size:12px;">
            You received this email because you placed an order at ${eFromName}.<br>
            Questions? Reply to this email.
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>
`

  // Send rich email to customer
  await transporter.sendMail({
    from: `"${fromName}" <${process.env.GMAIL_USER}>`,
    to,
    subject: `${icon} Your order ${orderId} is now: ${status}`,
    html,
  })

  // Send short text alert to admin
  const adminHtml = `
  <div style="font-family:sans-serif;padding:24px;background:#131310;color:#e5e2db;border:1px solid #2a2a24;border-radius:12px;max-width:500px;margin:0 auto;">
    <h3 style="color:#4ae183;margin:0 0 16px;font-size:16px;letter-spacing:0.05em;text-transform:uppercase;">Order Status Updated</h3>
    <table style="width:100%;border-collapse:collapse;font-size:14px;">
      <tr><td style="padding:6px 0;color:#737874;width:80px;">Order ID</td><td style="padding:6px 0;font-weight:700;font-family:monospace;color:#fcf9f2;">${eOrderId}</td></tr>
      <tr><td style="padding:6px 0;color:#737874;">Customer</td><td style="padding:6px 0;">${eName} (<a href="mailto:${to}" style="color:#4ae183;text-decoration:none;">${eTo}</a>)</td></tr>
      <tr><td style="padding:6px 0;color:#737874;">Status</td><td style="padding:6px 0;font-weight:700;color:${color};">${eStatus}</td></tr>
    </table>
    ${eComments ? `
    <div style="margin-top:16px;padding:12px;background:#1c1c18;border-radius:8px;border:1px solid #2a2a24;">
      <div style="color:#737874;font-size:11px;margin-bottom:4px;text-transform:uppercase;">Admin Comment</div>
      <div style="font-size:13px;line-height:1.5;">${eComments}</div>
    </div>
    ` : ""}
  </div>
  `

  await transporter.sendMail({
    from: `"System Alert" <${process.env.GMAIL_USER}>`,
    to: process.env.GMAIL_USER,
    subject: `[Alert] Order ${orderId} updated to ${status}`,
    html: adminHtml,
  })
}

export async function sendOrderConfirmationEmail({
  to,
  customerName,
  orderId,
  product,
  amount,
}: {
  to: string
  customerName: string
  orderId: string
  product: string
  amount: number
}) {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  const eName     = escapeHtml(customerName)
  const eOrderId  = escapeHtml(orderId)
  const eProduct  = escapeHtml(product)
  const eFromName = escapeHtml(fromName)

  const formattedAmount = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Order Confirmation</title></head>
<body style="margin:0;padding:0;background:#131310;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#131310;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#1c1c18;border-radius:16px;overflow:hidden;border:1px solid #2a2a24;">

        <!-- Header -->
        <tr><td style="background:#1c1c18;padding:36px 40px;text-align:center;border-bottom:1px solid #2a2a24;">
          <div style="font-size:40px;margin-bottom:12px;">🎉</div>
          <h1 style="margin:0;color:#fcf9f2;font-size:22px;font-weight:800;letter-spacing:-0.02em;">Order Confirmed!</h1>
          <p style="margin:8px 0 0;color:#737874;font-size:14px;">Thank you for shopping at ${eFromName}</p>
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:36px 40px;">
          <p style="color:#e5e2db;font-size:16px;margin:0 0 24px;">Hi <strong style="color:#fcf9f2;">${eName}</strong>,</p>
          <p style="color:#737874;font-size:14px;margin:0 0 28px;line-height:1.6;">
            We've received your order and payment. We're getting your items ready for shipment! Here is your auto-generated bill and receipt:
          </p>

          <!-- Order Details / Bill -->
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#252520;border-radius:12px;overflow:hidden;margin-bottom:24px;">
            <tr style="border-bottom:1px solid #2a2a24;">
              <td style="padding:14px 18px;color:#737874;font-size:13px;width:120px;">Order ID</td>
              <td style="padding:14px 18px;color:#4ae183;font-size:13px;font-family:monospace;font-weight:700;">${eOrderId}</td>
            </tr>
            <tr style="border-bottom:1px solid #2a2a24;">
              <td style="padding:14px 18px;color:#737874;font-size:13px;">Items</td>
              <td style="padding:14px 18px;color:#fcf9f2;font-size:13px;">${eProduct}</td>
            </tr>
            <tr>
              <td style="padding:14px 18px;color:#737874;font-size:13px;">Total Paid</td>
              <td style="padding:14px 18px;color:#fcf9f2;font-size:16px;font-weight:800;">${formattedAmount}</td>
            </tr>
          </table>

          <!-- CTA -->
          <div style="text-align:center;margin-top:32px;">
            <a href="${storeUrl}/track-order" style="display:inline-block;padding:14px 28px;background:#4ae183;color:#131310;text-decoration:none;border-radius:10px;font-size:15px;font-weight:700;">
              Track Your Order →
            </a>
          </div>
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:24px 40px;border-top:1px solid #2a2a24;text-align:center;">
          <p style="margin:0;color:#737874;font-size:12px;">
            You received this email because you placed an order at ${eFromName}.<br>
            Questions? Reply to this email.
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>
`

  // Resolve per-item prices from the products sheet so the PDF is itemized.
  let invoiceItems: { name: string; quantity: number; unitPrice: number }[] = [];
  try {
    const { getProducts } = await import("./sheets");
    const products = await getProducts();
    const productMap = new Map(products.map((p) => [p.name.toLowerCase(), p.price]));
    invoiceItems = product
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((segment) => {
        const m = segment.match(/^(.+)\s+x(\d+)$/i);
        const name = m ? m[1].trim() : segment;
        const quantity = m ? parseInt(m[2], 10) : 1;
        return { name, quantity, unitPrice: productMap.get(name.toLowerCase()) ?? 0 };
      });
  } catch {
    invoiceItems = [{ name: product, quantity: 1, unitPrice: amount }];
  }

  let attachments = [];
  try {
    const { ensureOrderInvoice } = await import("./sheets");
    const ensured = await ensureOrderInvoice(orderId).catch(() => null);
    if (ensured) {
      const { generateGstInvoicePdf } = await import("./pdf");
      const pdfBuffer = await generateGstInvoicePdf(ensured.invoice);
      attachments.push({
        filename: `Invoice_${ensured.invoice.invoiceNumber || orderId}.pdf`,
        content: pdfBuffer,
        contentType: "application/pdf",
      });
    } else {
      const pdfBuffer = await generateInvoicePdf({
        orderId,
        customerName,
        email: to,
        items: invoiceItems,
        amount,
      });
      attachments.push({
        filename: `Invoice_${orderId}.pdf`,
        content: pdfBuffer,
        contentType: "application/pdf",
      });
    }
  } catch (err) {
    console.error("Failed to generate PDF invoice for email:", err);
  }

  await transporter.sendMail({
    from: `"${fromName}" <${process.env.GMAIL_USER}>`,
    to,
    subject: `Order Confirmed: ${orderId}`,
    html,
    attachments,
  })
}

export async function sendInquiryReplyEmail({
  to,
  customerName,
  originalSubject,
  replyMessage,
}: {
  to: string
  customerName: string
  originalSubject: string
  replyMessage: string
}) {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  const eName     = escapeHtml(customerName)
  const eSubject  = escapeHtml(originalSubject)
  const eReply    = escapeHtml(replyMessage)
  const eFromName = escapeHtml(fromName)

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Reply to your inquiry</title></head>
<body style="margin:0;padding:0;background:#131310;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#131310;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#1c1c18;border-radius:16px;overflow:hidden;border:1px solid #2a2a24;">

        <!-- Header -->
        <tr><td style="background:#1c1c18;padding:36px 40px;text-align:center;border-bottom:1px solid #2a2a24;">
          <h1 style="margin:0;color:#fcf9f2;font-size:20px;font-weight:700;">Reply to your inquiry</h1>
          <p style="margin:8px 0 0;color:#737874;font-size:14px;">Re: ${eSubject}</p>
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:36px 40px;">
          <p style="color:#e5e2db;font-size:16px;margin:0 0 24px;">Hi <strong style="color:#fcf9f2;">${eName}</strong>,</p>
          <p style="color:#737874;font-size:14px;margin:0 0 24px;line-height:1.6;">
            Thank you for reaching out to us. Here is the response to your inquiry:
          </p>

          <!-- Reply Message -->
          <div style="background:#252520;border-left:4px solid #4ae183;border-radius:0 8px 8px 0;padding:20px;margin-bottom:32px;">
            <p style="margin:0;color:#fcf9f2;font-size:15px;line-height:1.7;white-space:pre-wrap;">${eReply}</p>
          </div>

          <p style="color:#737874;font-size:14px;margin:0;line-height:1.6;">
            If you have any further questions, simply reply to this email or visit our website.
          </p>

          <div style="text-align:center;margin-top:32px;">
            <a href="${storeUrl}" style="display:inline-block;padding:12px 24px;background:#4ae183;color:#131310;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">
              Visit Our Store
            </a>
          </div>
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:24px 40px;border-top:1px solid #2a2a24;text-align:center;">
          <p style="margin:0;color:#737874;font-size:12px;">
            ${eFromName}<br>
            306, Radhe Kishan Arista, oppo. Hirabhai Tower, Maninagar, Ahmedabad, Gujarat - 380008
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>
`

  await transporter.sendMail({
    from: `"${fromName}" <${process.env.GMAIL_USER}>`,
    to,
    subject: `Re: ${originalSubject}`,
    html,
  })
}

export async function sendNewsletterWelcomeEmail({ to }: { to: string }) {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  const eFromName = escapeHtml(fromName)

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Welcome to the Newsletter</title></head>
<body style="margin:0;padding:0;background:#131310;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#131310;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#1c1c18;border-radius:16px;overflow:hidden;border:1px solid #2a2a24;">

        <!-- Header -->
        <tr><td style="background:#1c1c18;padding:36px 40px;text-align:center;border-bottom:1px solid #2a2a24;">
          <div style="font-size:40px;margin-bottom:12px;">✉️</div>
          <h1 style="margin:0;color:#fcf9f2;font-size:22px;font-weight:800;letter-spacing:-0.02em;">Welcome!</h1>
        </td></tr>

        <!-- Body -->
        <tr><td style="padding:36px 40px;text-align:center;">
          <p style="color:#e5e2db;font-size:16px;margin:0 0 24px;line-height:1.6;">
            Thank you for subscribing to the <strong>${eFromName}</strong> newsletter!
          </p>
          <p style="color:#737874;font-size:14px;margin:0 0 24px;line-height:1.6;">
            We're excited to share our latest products, offers, and news with you. 
            Stay tuned for our upcoming updates!
          </p>

          <div style="text-align:center;margin-top:32px;">
            <a href="${storeUrl}" style="display:inline-block;padding:12px 24px;background:#4ae183;color:#131310;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">
              Visit Our Store
            </a>
          </div>
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:24px 40px;border-top:1px solid #2a2a24;text-align:center;">
          <p style="margin:0;color:#737874;font-size:12px;">
            ${eFromName}<br>
            306, Radhe Kishan Arista, oppo. Hirabhai Tower, Maninagar, Ahmedabad, Gujarat - 380008
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>
`

  await transporter.sendMail({
    from: `"${fromName}" <${process.env.GMAIL_USER}>`,
    to,
    subject: `Welcome to the ${fromName} Newsletter!`,
    html,
  })
}

// ── Password Reset Email ───────────────────────────────────────────────────────
export async function sendPasswordResetEmail({
  to,
  name,
  resetUrl,
}: {
  to: string
  name: string
  resetUrl: string
}): Promise<boolean> {
  const fromName = process.env.EMAIL_FROM_NAME || "CLASPO"
  const eName = escapeHtml(name || "Customer")
  const eUrl = escapeHtml(resetUrl)

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#F5F5F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#F5F5F5;padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#FFFFFF;border-radius:12px;border:1px solid #E5E5E5;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.04);">
        <!-- Header -->
        <tr>
          <td style="background:#303638;padding:28px 36px;text-align:center;">
            <div style="color:#FFFFFF;font-size:24px;font-weight:900;letter-spacing:0.04em;">CLASPO</div>
            <div style="color:#F36B12;font-size:11px;font-weight:700;letter-spacing:0.12em;margin-top:4px;">SMART HOME SOLUTIONS</div>
          </td>
        </tr>

        <!-- Content -->
        <tr>
          <td style="padding:36px 36px 28px;">
            <h2 style="margin:0 0 16px;color:#17191C;font-size:20px;font-weight:800;">Password Reset Request</h2>
            <p style="color:#555555;font-size:15px;line-height:1.6;margin:0 0 20px;">
              Hello ${eName},
            </p>
            <p style="color:#555555;font-size:15px;line-height:1.6;margin:0 0 28px;">
              We received a request to reset the password for your CLASPO account. Click the button below to set a new password. This link will expire in <strong>1 hour</strong>.
            </p>

            <div style="text-align:center;margin:32px 0;">
              <a href="${eUrl}" style="display:inline-block;padding:14px 32px;background:#F36B12;color:#FFFFFF;text-decoration:none;border-radius:8px;font-size:15px;font-weight:700;letter-spacing:0.02em;box-shadow:0 4px 12px rgba(243,107,18,0.3);">
                Reset Password
              </a>
            </div>

            <p style="color:#747474;font-size:13px;line-height:1.6;margin:28px 0 0;padding-top:20px;border-top:1px solid #E5E5E5;">
              If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.
            </p>
            <p style="color:#999999;font-size:12px;margin:12px 0 0;word-break:break-all;">
              Button not working? Copy and paste this link into your browser:<br>
              <a href="${eUrl}" style="color:#F36B12;">${eUrl}</a>
            </p>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding:20px 36px;background:#FAFAFA;border-top:1px solid #E5E5E5;text-align:center;">
            <p style="margin:0;color:#747474;font-size:12px;line-height:1.5;">
              ${fromName} &middot; Smart Solutions for Everyday Living<br>
              306, Radhe Kishan Arista, oppo. Hirabhai Tower, Maninagar, Ahmedabad, Gujarat - 380008
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
`

  try {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      console.log(`[Email Mock] Password reset email queued for ${to}`)
      return true
    }
    await transporter.sendMail({
      from: `"${fromName}" <${process.env.GMAIL_USER}>`,
      to,
      subject: `Reset Your ${fromName} Password`,
      html,
    })
    return true
  } catch (err) {
    console.error("Failed to send password reset email:", err)
    console.log(`[Email Fallback] Failed to send password reset email to ${to}`)
    return false
  }
}

export async function sendReturnStatusEmail({
  to,
  customerName,
  returnId,
  orderId,
  status,
  amount,
  remarks,
  walletBalance,
}: {
  to: string
  customerName: string
  returnId: string
  orderId: string
  status: "Requested" | "Approved" | "Return Received" | "Wallet Credited" | "Rejected"
  amount: number
  remarks?: string
  walletBalance?: number
}) {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  const eName = escapeHtml(customerName)
  const eReturnId = escapeHtml(returnId)
  const eOrderId = escapeHtml(orderId)
  const eStatus = escapeHtml(status)
  const eRemarks = remarks ? escapeHtml(remarks) : ""
  const eAmount = `₹${Number(amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  const statusHeadlines: Record<typeof status, string> = {
    Requested: "Return Request Submitted",
    Approved: "Return Request Approved",
    "Return Received": "Returned Product Received",
    "Wallet Credited": "Amount Credited to CLASPO Wallet",
    Rejected: "Return Request Rejected",
  }

  const headline = statusHeadlines[status]
  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>${escapeHtml(headline)}</title></head>
<body style="margin:0;padding:0;background:#131310;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#131310;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#1c1c18;border-radius:16px;overflow:hidden;border:1px solid #2a2a24;">
        <tr><td style="padding:32px 36px;border-bottom:1px solid #2a2a24;text-align:center;">
          <h1 style="margin:0;color:#fcf9f2;font-size:22px;font-weight:800;">${escapeHtml(headline)}</h1>
          <p style="margin:8px 0 0;color:#9ca3af;font-size:13px;">${escapeHtml(fromName)}</p>
        </td></tr>
        <tr><td style="padding:32px 36px;color:#e5e2db;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 16px;">Hi <strong style="color:#fcf9f2;">${eName}</strong>,</p>
          <p style="margin:0 0 18px;">Your return request <strong style="color:#fcf9f2;">${eReturnId}</strong> for order <strong style="color:#fcf9f2;">${eOrderId}</strong> is now <strong style="color:#4ae183;">${eStatus}</strong>.</p>
          <div style="background:#252520;border:1px solid #2a2a24;border-radius:10px;padding:16px;margin-bottom:20px;">
            <div><strong>Return ID:</strong> ${eReturnId}</div>
            <div><strong>Order ID:</strong> ${eOrderId}</div>
            <div><strong>Amount:</strong> ${escapeHtml(eAmount)}</div>
            ${walletBalance != null ? `<div><strong>Updated CLASPO Wallet Balance:</strong> ₹${Number(walletBalance).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>` : ""}
            ${eRemarks ? `<div style="margin-top:8px;"><strong>Remarks:</strong> ${eRemarks}</div>` : ""}
          </div>
          <a href="${escapeHtml(storeUrl)}/${status === "Wallet Credited" ? "wallet" : "track-order"}" style="display:inline-block;padding:12px 24px;background:#F36B12;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">
            ${status === "Wallet Credited" ? "View CLASPO Wallet" : "View Order Details"}
          </a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  try {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      console.log(`[Email Mock] Return status (${status}) email queued for ${to}`)
      return true
    }
    await transporter.sendMail({
      from: `"${fromName}" <${process.env.GMAIL_USER}>`,
      to,
      subject: `${headline} — ${returnId}`,
      html,
    })
    return true
  } catch (err) {
    console.error("Failed to send return status email:", err)
    return false
  }
}

export async function sendPersonalCouponEmail(params: {
  to: string
  customerName?: string
  couponCode: string
  discountPercentage: number
  validFromDisplay: string
  validTillDisplay: string
  bannerImageUrl?: string
}): Promise<{ success: boolean; error?: string }> {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  const eName = escapeHtml(params.customerName || "Valued Customer")
  const eCode = escapeHtml(params.couponCode)
  const eDiscount = escapeHtml(`${params.discountPercentage}%`)
  const eValidFrom = escapeHtml(params.validFromDisplay)
  const eValidTill = escapeHtml(params.validTillDisplay)
  const eTo = escapeHtml(params.to)
  const eBanner = params.bannerImageUrl ? escapeHtml(params.bannerImageUrl) : ""

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Your Exclusive CLASPO Coupon</title></head>
<body style="margin:0;padding:0;background:#FFF8F3;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFF8F3;padding:32px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
        <tr><td style="background:#17191C;padding:28px 32px;text-align:center;">
          <h1 style="margin:0;color:#FFFFFF;font-size:22px;font-weight:800;">An Exclusive ${eDiscount} OFF Coupon For You</h1>
          <p style="margin:8px 0 0;color:#D1D5DB;font-size:13px;">CLASPO Personal Invitation</p>
        </td></tr>
        ${
          eBanner
            ? `<tr><td style="padding:0;">
          <img src="${eBanner}" alt="CLASPO Exclusive Offer" style="display:block;width:100%;max-height:260px;object-fit:cover;" />
        </td></tr>`
            : ""
        }
        <tr><td style="padding:28px 32px;color:#17191C;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 16px;">Hi <strong>${eName}</strong>,</p>
          <p style="margin:0 0 20px;color:#4B5563;">
            You have received a personal discount coupon from CLASPO for <strong>${eDiscount} OFF</strong> your order.
          </p>

          <div style="background:#FFF7ED;border:2px dashed #F36B12;border-radius:12px;padding:18px;text-align:center;margin-bottom:20px;">
            <div style="font-size:12px;font-weight:700;color:#9A3412;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:6px;">
              Your Personal Coupon Code
            </div>
            <div style="font-family:monospace;font-size:26px;font-weight:900;color:#17191C;letter-spacing:0.12em;">
              ${eCode}
            </div>
            <div style="margin-top:8px;font-size:14px;font-weight:700;color:#F36B12;">
              Save ${eDiscount} at Checkout
            </div>
          </div>

          <div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:10px;padding:14px 16px;margin-bottom:20px;font-size:13.5px;color:#374151;">
            <div style="margin-bottom:6px;"><strong>Valid From:</strong> ${eValidFrom}</div>
            <div><strong>Valid Till:</strong> ${eValidTill}</div>
          </div>

          <div style="background:#FEF2F2;border:1px solid #FECACA;border-radius:10px;padding:12px 16px;margin-bottom:24px;font-size:13px;color:#991B1B;">
            <strong>Personal One-Time Coupon:</strong> This coupon is exclusively linked to <strong>${eTo}</strong> and can only be redeemed once using this registered email account.
          </div>

          <div style="text-align:center;">
            <a href="${escapeHtml(storeUrl)}/products" style="display:inline-block;padding:13px 28px;background:#F36B12;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;">
              Shop Now &rarr;
            </a>
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  try {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      console.log(`[Email Mock] Personal coupon ${params.couponCode} queued for ${params.to}`)
      return { success: true }
    }
    await transporter.sendMail({
      from: `"${fromName}" <${process.env.GMAIL_USER}>`,
      to: params.to,
      subject: `Your Personal CLASPO Coupon (${params.discountPercentage}% OFF): ${params.couponCode}`,
      html,
    })
    return { success: true }
  } catch (err: any) {
    console.error(`Failed to send personal coupon email to ${params.to}:`, err)
    return { success: false, error: err?.message || "Failed to send email" }
  }
}

export async function sendRegistrationOtpEmail(params: {
  to: string
  otp: string
  expiresInMinutes: number
}): Promise<{ success: boolean; error?: string }> {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const eOtp = escapeHtml(params.otp)
  const eMinutes = escapeHtml(String(params.expiresInMinutes))

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>CLASPO Email Verification OTP</title></head>
<body style="margin:0;padding:0;background:#FFF8F3;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFF8F3;padding:32px 16px;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
        <tr><td style="background:#17191C;padding:28px 32px;text-align:center;">
          <h1 style="margin:0;color:#FFFFFF;font-size:22px;font-weight:800;">Verify Your Email Address</h1>
          <p style="margin:8px 0 0;color:#D1D5DB;font-size:13px;">CLASPO Account Registration</p>
        </td></tr>
        <tr><td style="padding:32px;color:#17191C;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 16px;color:#374151;">
            Use the one-time verification code below to verify your email address and complete your CLASPO registration:
          </p>
          <div style="background:#FFF7ED;border:2px dashed #F36B12;border-radius:12px;padding:20px;text-align:center;margin:20px 0;">
            <div style="font-size:12px;font-weight:700;color:#9A3412;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:8px;">
              Verification Code
            </div>
            <div style="font-family:monospace;font-size:32px;font-weight:900;color:#17191C;letter-spacing:0.18em;">
              ${eOtp}
            </div>
          </div>
          <p style="margin:0 0 12px;font-size:13.5px;color:#4B5563;">
            This OTP expires in <strong>${eMinutes} minutes</strong> and can only be used once.
          </p>
          <p style="margin:0;font-size:12.5px;color:#6B7280;">
            If you did not request this verification code, you can safely ignore this email.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  try {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      console.log(`[Email Mock] Registration OTP email queued for ${params.to}`)
      return { success: true }
    }
    await transporter.sendMail({
      from: `"${fromName}" <${process.env.GMAIL_USER}>`,
      to: params.to,
      subject: `CLASPO Email Verification Code`,
      html,
    })
    return { success: true }
  } catch (err: any) {
    console.error(`Failed to send registration OTP email to ${params.to}:`, err)
    return { success: false, error: err?.message || "Failed to send verification email" }
  }
}

export async function sendGatewayRefundInitiatedEmail(params: {
  to: string
  customerName: string
  orderId: string
  refundAmount: number
  paymentMethod: string
  refundStatus: string
  refundTransactionId?: string
}): Promise<{ success: boolean; error?: string }> {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  const eName = escapeHtml(params.customerName || "Customer")
  const eOrderId = escapeHtml(params.orderId)
  const eAmount = escapeHtml(
    `₹${Number(params.refundAmount || 0).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  )
  const ePaymentMethod = escapeHtml(params.paymentMethod || "Original Payment Method")
  const eStatus = escapeHtml(params.refundStatus || "Refund Initiated")
  const eTxId = params.refundTransactionId ? escapeHtml(params.refundTransactionId) : ""

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>CLASPO Refund Initiated</title></head>
<body style="margin:0;padding:0;background:#FFF8F3;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFF8F3;padding:32px 16px;">
    <tr><td align="center">
      <table width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
        <tr><td style="background:#17191C;padding:26px 32px;text-align:center;">
          <div style="font-size:12px;font-weight:800;letter-spacing:0.14em;color:#F36B12;text-transform:uppercase;margin-bottom:6px;">CLASPO</div>
          <h1 style="margin:0;color:#FFFFFF;font-size:21px;font-weight:800;">Refund Initiated</h1>
        </td></tr>
        <tr><td style="padding:30px 32px;color:#17191C;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 14px;">Hi <strong>${eName}</strong>,</p>
          <p style="margin:0 0 18px;color:#374151;">
            Your refund for cancelled order <strong>${eOrderId}</strong> has been initiated to your original payment method. You should receive the amount within <strong>24–48 working hours</strong>.
          </p>
          <div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:12px;padding:16px 18px;margin-bottom:20px;font-size:14px;color:#374151;">
            <div style="margin-bottom:8px;"><strong>Order ID:</strong> ${eOrderId}</div>
            <div style="margin-bottom:8px;"><strong>Refund Amount:</strong> <span style="color:#059669;font-weight:800;">${eAmount}</span></div>
            <div style="margin-bottom:8px;"><strong>Original Payment Method:</strong> ${ePaymentMethod}</div>
            <div style="margin-bottom:${eTxId ? "8px" : "0"};"><strong>Refund Status:</strong> ${eStatus}</div>
            ${eTxId ? `<div><strong>Refund Reference ID:</strong> <span style="font-family:monospace;">${eTxId}</span></div>` : ""}
          </div>
          <p style="margin:0 0 22px;font-size:13.5px;color:#6B7280;">
            Bank and card processing times may vary slightly depending on your payment provider.
          </p>
          <div style="text-align:center;">
            <a href="${escapeHtml(storeUrl)}/track-order" style="display:inline-block;padding:12px 26px;background:#F36B12;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:700;font-size:14.5px;">
              View Order Status &rarr;
            </a>
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  try {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      console.log(`[Email Mock] Gateway refund email queued for ${params.to} (Order ${params.orderId})`)
      return { success: true }
    }
    await transporter.sendMail({
      from: `"${fromName}" <${process.env.GMAIL_USER}>`,
      to: params.to,
      subject: `CLASPO Refund Initiated for Order ${params.orderId} (${eAmount})`,
      html,
    })
    return { success: true }
  } catch (err: any) {
    console.error(`Failed to send gateway refund email to ${params.to}:`, err)
    return { success: false, error: err?.message || "Failed to send refund email" }
  }
}

export async function sendUpiRefundCompletedEmail(params: {
  to: string
  customerName: string
  orderId: string
  refundAmount: number
  upiTransactionId: string
  customerUpiId: string
  refundDate: string
}): Promise<{ success: boolean; error?: string }> {
  const fromName = process.env.EMAIL_FROM_NAME ?? "CLASPO"
  const storeUrl = process.env.NEXT_PUBLIC_STORE_URL ?? "https://claspo.store"

  const eName = escapeHtml(params.customerName || "Customer")
  const eOrderId = escapeHtml(params.orderId)
  const eAmount = escapeHtml(
    `₹${Number(params.refundAmount || 0).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  )
  const eUtr = escapeHtml(params.upiTransactionId)
  const eUpiId = escapeHtml(params.customerUpiId)
  const parsedDate = new Date(params.refundDate)
  const formattedDate = Number.isNaN(parsedDate.getTime())
    ? params.refundDate
    : parsedDate.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }) + " IST"
  const eDate = escapeHtml(formattedDate)

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>CLASPO UPI Refund Completed</title></head>
<body style="margin:0;padding:0;background:#FFF8F3;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFF8F3;padding:32px 16px;">
    <tr><td align="center">
      <table width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;">
        <tr><td style="background:#17191C;padding:26px 32px;text-align:center;">
          <div style="font-size:12px;font-weight:800;letter-spacing:0.14em;color:#F36B12;text-transform:uppercase;margin-bottom:6px;">CLASPO</div>
          <h1 style="margin:0;color:#FFFFFF;font-size:21px;font-weight:800;">UPI Refund Completed</h1>
        </td></tr>
        <tr><td style="padding:30px 32px;color:#17191C;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 14px;">Hi <strong>${eName}</strong>,</p>
          <p style="margin:0 0 18px;color:#374151;">
            Your refund for cancelled order <strong>${eOrderId}</strong> has been transferred to your UPI account (<strong>${eUpiId}</strong>).
          </p>
          <div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:12px;padding:16px 18px;margin-bottom:20px;font-size:14px;color:#374151;">
            <div style="margin-bottom:8px;"><strong>Order ID:</strong> ${eOrderId}</div>
            <div style="margin-bottom:8px;"><strong>Refund Amount:</strong> <span style="color:#059669;font-weight:800;">${eAmount}</span></div>
            <div style="margin-bottom:8px;"><strong>Refund Method:</strong> UPI Transfer</div>
            <div style="margin-bottom:8px;"><strong>Customer UPI ID:</strong> <span style="font-family:monospace;">${eUpiId}</span></div>
            <div style="margin-bottom:8px;"><strong>UPI Transaction Reference:</strong> <span style="font-family:monospace;">${eUtr}</span></div>
            <div><strong>Refund Date:</strong> ${eDate}</div>
          </div>
          <div style="text-align:center;">
            <a href="${escapeHtml(storeUrl)}/track-order" style="display:inline-block;padding:12px 26px;background:#F36B12;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:700;font-size:14.5px;">
              View Order Details &rarr;
            </a>
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  try {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
      console.log(`[Email Mock] UPI refund completed email queued for ${params.to} (Order ${params.orderId})`)
      return { success: true }
    }
    await transporter.sendMail({
      from: `"${fromName}" <${process.env.GMAIL_USER}>`,
      to: params.to,
      subject: `CLASPO UPI Refund Completed for Order ${params.orderId} (${eAmount})`,
      html,
    })
    return { success: true }
  } catch (err: any) {
    console.error(`Failed to send UPI refund email to ${params.to}:`, err)
    return { success: false, error: err?.message || "Failed to send UPI refund email" }
  }
}

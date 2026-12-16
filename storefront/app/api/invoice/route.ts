import { NextResponse } from "next/server";
import { generateGstInvoicePdf } from "@/lib/pdf";
import { verifyInvoiceToken } from "@/lib/invoice-token";
import { ensureOrderInvoice } from "@/lib/sheets";
import { getProductManagerSession } from "@/lib/pm-auth";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const paymentId = searchParams.get("paymentId");
  const orderId = searchParams.get("orderId");
  const token = searchParams.get("token") ?? "";
  const format = searchParams.get("format") ?? "pdf";

  const lookupKey = orderId || paymentId;
  if (!lookupKey) {
    return NextResponse.json({ error: "Missing orderId or paymentId" }, { status: 400 });
  }

  try {
    // Authorization:
    // 1. Valid signed invoice token for paymentId (order-confirmed page & email)
    // 2. Authenticated Product Manager session (PM Order Management)
    // 3. Authenticated Customer NextAuth session matching order.email (Track Order)
    let authorized = false;
    let sessionEmail: string | null = null;

    if (paymentId && verifyInvoiceToken(paymentId, token)) {
      authorized = true;
    }

    if (!authorized) {
      const pmSession = await getProductManagerSession().catch(() => null);
      if (pmSession) {
        authorized = true;
      }
    }

    if (!authorized) {
      const { getServerSession } = await import("next-auth");
      const { authOptions } = await import("@/lib/auth");
      const session = await getServerSession(authOptions);
      if (session?.user?.email) {
        sessionEmail = session.user.email.trim().toLowerCase();
      } else {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const result = await ensureOrderInvoice(lookupKey);
    if (!result) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (!authorized && sessionEmail) {
      if (result.order.email.trim().toLowerCase() !== sessionEmail) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    if (format === "json") {
      return NextResponse.json({ success: true, invoice: result.invoice });
    }

    const pdfBuffer = await generateGstInvoicePdf(result.invoice);
    const filename = `Invoice_${result.invoice.invoiceNumber || result.order.orderId}.pdf`;

    return new NextResponse(pdfBuffer as any, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    console.error("Failed to generate invoice:", err);
    return NextResponse.json({ error: "Failed to generate invoice" }, { status: 500 });
  }
}

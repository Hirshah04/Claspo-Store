import PDFDocument from "pdfkit";
import path from "path";
import fs from "fs";
import {
  buildDetailedCalculationRows,
  formatInvoiceCurrency,
  formatInvoicePercent,
  type GstInvoiceData,
} from "./gst-invoice";

export interface InvoiceLineItem {
  name: string;
  quantity: number;
  unitPrice: number; // 0 means price unknown
}

export interface LegacyInvoiceInput {
  orderId: string;
  customerName: string;
  email: string;
  items: InvoiceLineItem[];
  amount: number;
  date?: string;
}

function formatInrDate(isoOrDate?: string): string {
  if (!isoOrDate) {
    return new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  }
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export async function generateGstInvoicePdf(invoice: GstInvoiceData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 36, size: "A4" });
      const buffers: Buffer[] = [];

      doc.on("data", buffers.push.bind(buffers));
      doc.on("end", () => resolve(Buffer.concat(buffers)));
      doc.on("error", reject);

      const PRIMARY = "#F36B12";
      const DARK = "#17191C";
      const MUTED = "#6B7280";
      const BORDER = "#E5E7EB";
      const BG_LIGHT = "#F9FAFB";

      // PDFKit's built-in Helvetica uses WinAnsiEncoding (no ₹ glyph); use Rs. .../- format
      const fmt = formatInvoiceCurrency;

      // Top accent bar
      doc.rect(0, 0, doc.page.width, 8).fill(PRIMARY);

      // Header: Logo + Sold By
      const logoPath = path.join(process.cwd(), "public", "images", "claspo-latest-logo.png");
      if (fs.existsSync(logoPath)) {
        doc.image(logoPath, 36, 24, { fit: [120, 46] });
      } else {
        doc.fillColor(PRIMARY).font("Helvetica-Bold").fontSize(20).text("CLASPO", 36, 28);
      }

      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(10)
        .text(`Sold By: ${invoice.soldBy.companyName}`, 240, 24, { align: "right", width: 319 });
      doc.fillColor(MUTED).font("Helvetica").fontSize(8.5)
        .text(invoice.soldBy.address, 240, 38, { align: "right", width: 319 })
        .text(`${invoice.soldBy.email}  |  ${invoice.soldBy.phone}`, 240, doc.y + 2, { align: "right", width: 319 });

      // Title + Meta Box
      const metaTop = 86;
      doc.fillColor(PRIMARY).font("Helvetica-Bold").fontSize(18).text("TAX INVOICE", 36, metaTop);
      doc.fillColor(MUTED).font("Helvetica").fontSize(8.5)
        .text("Tax Regime: IGST", 36, metaTop + 21);

      doc.rect(310, metaTop - 4, 249, 44).fillAndStroke(BG_LIGHT, BORDER);
      doc.fillColor(MUTED).font("Helvetica-Bold").fontSize(8)
        .text("INVOICE NO:", 318, metaTop + 3)
        .text("INVOICE DATE:", 318, metaTop + 15)
        .text("ORDER ID:", 318, metaTop + 27);
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(8.5)
        .text(invoice.invoiceNumber || "—", 390, metaTop + 3, { align: "right", width: 161 });
      doc.font("Helvetica").fontSize(8.5)
        .text(formatInrDate(invoice.invoiceDate), 390, metaTop + 15, { align: "right", width: 161 })
        .text(`${invoice.orderId} (${formatInrDate(invoice.orderDate)})`, 390, metaTop + 27, { align: "right", width: 161 });

      // Billing & Shipping Addresses
      const addrTop = 142;
      const boxW = 255;
      const addrBoxH = invoice.customerGstin ? 84 : 74;
      doc.rect(36, addrTop, boxW, addrBoxH).fillAndStroke("#FFFFFF", BORDER);
      doc.rect(304, addrTop, boxW, addrBoxH).fillAndStroke("#FFFFFF", BORDER);

      doc.fillColor(PRIMARY).font("Helvetica-Bold").fontSize(8).text("BILLING ADDRESS", 44, addrTop + 8);
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(9.5).text(invoice.customerName, 44, addrTop + 20, { width: boxW - 16 });
      doc.fillColor(MUTED).font("Helvetica").fontSize(8)
        .text(invoice.billingAddress || invoice.shippingAddress || "—", 44, doc.y + 2, { width: boxW - 16, height: 28 })
        .text(`${invoice.email}${invoice.phoneNumber ? `  |  ${invoice.phoneNumber}` : ""}`, 44, addrTop + 58, { width: boxW - 16 });
      if (invoice.customerGstin) {
        doc.fillColor(DARK).font("Helvetica-Bold").fontSize(8)
          .text(`Customer GSTIN: ${invoice.customerGstin}`, 44, addrTop + 70, { width: boxW - 16 });
      }

      doc.fillColor(PRIMARY).font("Helvetica-Bold").fontSize(8).text("SHIPPING ADDRESS", 312, addrTop + 8);
      doc.fillColor(DARK).font("Helvetica-Bold").fontSize(9.5).text(invoice.customerName, 312, addrTop + 20, { width: boxW - 16 });
      doc.fillColor(MUTED).font("Helvetica").fontSize(8)
        .text(invoice.shippingAddress || invoice.billingAddress || "—", 312, doc.y + 2, { width: boxW - 16, height: 28 })
        .text(`${invoice.email}${invoice.phoneNumber ? `  |  ${invoice.phoneNumber}` : ""}`, 312, addrTop + 58, { width: boxW - 16 });

      // Product Table Header (A4 usable width: 523pt from x=36 to x=559)
      const cols = [
        { label: "Product", x: 38, w: 110, align: "left" as const },
        { label: "HSN", x: 150, w: 52, align: "center" as const },
        { label: "Quantity", x: 204, w: 32, align: "center" as const },
        { label: "Gross Amount", x: 238, w: 54, align: "right" as const },
        { label: "Discount Amt", x: 294, w: 50, align: "right" as const },
        { label: "Taxable Amount", x: 346, w: 56, align: "right" as const },
        { label: "IGST (%)", x: 404, w: 34, align: "center" as const },
        { label: "IGST Amount", x: 440, w: 54, align: "right" as const },
        { label: "Net Amount", x: 496, w: 61, align: "right" as const },
      ];

      let y = addrTop + addrBoxH + 14;
      const drawTableHeader = (topY: number) => {
        doc.rect(36, topY, 523, 24).fill(PRIMARY);
        doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(6.6);
        for (const c of cols) {
          doc.text(c.label, c.x, topY + 6, { width: c.w, align: c.align });
        }
        return topY + 28;
      };

      y = drawTableHeader(y);

      for (let idx = 0; idx < invoice.items.length; idx++) {
        const item = invoice.items[idx];
        const hsnText = item.hsn || "—";

        doc.font("Helvetica-Bold").fontSize(7.5);
        const h1 = doc.heightOfString(item.productName, { width: cols[0].w });
        const rowH = Math.max(20, h1 + 4);

        if (y + rowH > doc.page.height - 190) {
          doc.addPage();
          y = drawTableHeader(36);
        }

        if (idx % 2 === 1) {
          doc.rect(36, y - 2, 523, rowH + 4).fill(BG_LIGHT);
        }

        doc.fillColor(DARK).font("Helvetica-Bold").fontSize(7.5)
          .text(item.productName, cols[0].x, y, { width: cols[0].w });
        doc.fillColor(MUTED).font("Helvetica").fontSize(7.5)
          .text(hsnText, cols[1].x, y, { width: cols[1].w, align: "center" });

        doc.fillColor(DARK).font("Helvetica").fontSize(7)
          .text(String(item.quantity), cols[2].x, y, { width: cols[2].w, align: "center" })
          .text(fmt(item.grossAmount), cols[3].x, y, { width: cols[3].w, align: "right" })
          .text(fmt(item.discountAmount), cols[4].x, y, { width: cols[4].w, align: "right" })
          .text(fmt(item.taxableValue), cols[5].x, y, { width: cols[5].w, align: "right" })
          .text(formatInvoicePercent(item.igstRate), cols[6].x, y, { width: cols[6].w, align: "center" })
          .text(fmt(item.igst), cols[7].x, y, { width: cols[7].w, align: "right" });

        doc.font("Helvetica-Bold").fontSize(7)
          .text(fmt(item.total), cols[8].x, y, { width: cols[8].w, align: "right" });

        y += rowH + 4;
        doc.moveTo(36, y).lineTo(559, y).lineWidth(0.5).strokeColor(BORDER).stroke();
        y += 5;
      }

      // Detailed Invoice Calculation Section
      const calcRows = buildDetailedCalculationRows(invoice);
      if (y > doc.page.height - 235) {
        doc.addPage();
        y = 40;
      }

      const calcTop = y + 8;
      doc.fillColor(PRIMARY).font("Helvetica-Bold").fontSize(10.5)
        .text("Detailed Invoice Calculation", 36, calcTop);

      let sy = calcTop + 18;
      const boxX = 36;
      const boxWidth = 523;

      for (const row of calcRows) {
        const rowHeight = row.highlight ? 26 : 19;

        if (sy + rowHeight > doc.page.height - 74) {
          doc.addPage();
          sy = 40;
        }

        if (row.highlight) {
          doc.rect(boxX, sy, boxWidth, rowHeight).fill(PRIMARY);
          doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(10)
            .text(row.label, boxX + 12, sy + 7, { width: 250, align: "left" });
          doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(10.5)
            .text(row.result, boxX + 270, sy + 7, { width: 241, align: "right" });
          sy += rowHeight + 4;
        } else {
          doc.rect(boxX, sy, boxWidth, rowHeight).fillAndStroke("#FFFFFF", BORDER);
          doc.fillColor(DARK).font("Helvetica-Bold").fontSize(8.5)
            .text(row.label, boxX + 12, sy + 5, { width: 250, align: "left" });
          doc.fillColor(DARK).font("Helvetica-Bold").fontSize(8.5)
            .text(row.result, boxX + 270, sy + 5, { width: 241, align: "right" });
          sy += rowHeight;
        }
      }

      // Footer (placed safely inside the 36pt bottom margin with lineBreak: false to prevent extra blank pages)
      const footerY = doc.page.height - 62;
      doc.moveTo(36, footerY - 8).lineTo(559, footerY - 8).lineWidth(0.8).strokeColor(BORDER).stroke();
      doc.fillColor(MUTED).font("Helvetica").fontSize(8)
        .text("This is a computer-generated GST Tax Invoice from CLASPO UTILITIES PRIVATE LIMITED.", 36, footerY, {
          align: "center",
          width: 523,
          lineBreak: false,
        })
        .text("For support, contact support@claspo.store or +91 6351854283.", 36, footerY + 12, {
          align: "center",
          width: 523,
          lineBreak: false,
        });

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

// Backward-compatible wrapper for legacy callers
export async function generateInvoicePdf(input: LegacyInvoiceInput): Promise<Buffer> {
  const { SELLER_DETAILS } = await import("./gst-invoice");
  const items = input.items.map((it) => {
    const lineGross = Math.round(it.quantity * it.unitPrice * 100) / 100;
    return {
      productId: "",
      productName: it.name,
      description: "—",
      hsn: "",
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      unitDiscount: 0,
      grossAmount: lineGross,
      discountAmount: 0,
      taxableValue: lineGross,
      igstRate: 0,
      igst: 0,
      cgst: 0,
      sgst: 0,
      cessRate: 0,
      cess: 0,
      total: lineGross,
    };
  });
  const subtotal = Math.round(items.reduce((s, i) => s + i.total, 0) * 100) / 100;
  return generateGstInvoicePdf({
    orderId: input.orderId,
    orderNumber: "",
    orderDate: input.date || new Date().toISOString(),
    invoiceNumber: input.orderId,
    invoiceDate: input.date || new Date().toISOString(),
    soldBy: SELLER_DETAILS,
    customerName: input.customerName,
    email: input.email,
    phoneNumber: "",
    billingAddress: "",
    shippingAddress: "",
    isIntraState: false,
    items,
    summary: {
      totalQuantity: items.reduce((s, i) => s + i.quantity, 0),
      grossAmount: subtotal,
      totalDiscountAmount: 0,
      totalTaxableValue: subtotal,
      totalIgst: 0,
      totalCgst: 0,
      totalSgst: 0,
      totalCess: 0,
      handlingCharges: 0,
      walletDiscount: 0,
      couponDiscountPercent: 0,
      grandTotal: input.amount || subtotal,
    },
  });
}

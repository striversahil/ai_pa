// core-quote/sample.ts — realistic preview data for the WYSIWYG builder.
import type { CoreQuote } from "./types";
import type { QuoteCoreLine } from "./document";
import { computeLine } from "./document";

const make = (no: number, name: string, description: string, qty: number, unit: string, rate: number, gstPct = 18, discountPct = 0): QuoteCoreLine => {
  const money = computeLine({ qty, rate, gstPct, discountPct }, "exclusive");
  return {
    no, itemIndex: no - 1, name, description, media: [], qty, unit, rate, discountPct, gstPct,
    gstAmount: money.gstAmount, amount: money.amount, rateSource: "management",
  };
};

// Two lines carry a discount so the Discount column and the totals line have
// something to show the moment the builder is opened.
export const SAMPLE_ITEMS: QuoteCoreLine[] = [
  make(1, "Industrial Conveyor Belt", "EPDM 3-ply, 800 mm width, cut-to-length. Grade M-24, heat resistant up to 80\u00b0C.", 42, "m", 1850, 18, 5),
  make(2, "Conveyor Idler Roller", "Steel roller, 89 mm dia \u00d7 310 mm face, sealed bearing, painted finish.", 36, "pcs", 1240, 18, 2.5),
  make(3, "Drive Pulley \u2014 400 mm", "Rubber lagged head pulley, 400 mm dia \u00d7 900 mm face, 40 mm shaft.", 2, "pcs", 18500),
  make(4, "Gear Box — 15 HP", "Helical inline gearbox, ratio 20:1, foot mounted, with backstop.", 1, "pcs", 46500),
  make(5, "Conveyor Structure — 12 m", "Modular stringer frame, MS fabricated, primer + enamel paint, with legs.", 3, "set", 27800),
  make(6, "Installation & Commissioning", "Site installation, alignment, trial run and operator briefing at Nashik plant.", 1, "job", 32000),
];

export function sampleQuote(): CoreQuote {
  return {
    id: "sample", quoteNo: "EST-26120007", enquiryId: "ENQ-20261207-14", org: "default",
    clientName: "Shreeji Agro Foods Pvt. Ltd.", contactName: "Rakesh Patel",
    contactEmail: "rakesh@shreejiagro.example", contactPhone: "+91 98250 44120",
    shipAddress: "Plot 42, MIDC Industrial Area, Satpur, Nashik, Maharashtra 422007",
    billingAddress: "Plot 42, MIDC Industrial Area, Satpur, Nashik, Maharashtra 422007",
    notes: "", terms: "", txDiscountMode: "before_tax", txDiscountKind: "pct",
    txDiscountValue: 0, shippingCharge: 0, shippingGstPct: 18, roundOff: 0,
    currency: "INR", status: "sent", source: "app", gstPctDefault: 18,
    subTotal: 0, gstTotal: 0, total: 0, issuedAt: "2026-12-09T05:15:00.000Z", issuedBy: "Priya Sharma",
    sentAt: "2026-12-09T05:15:00.000Z", acceptedAt: "", declinedAt: "", soId: "", soNumber: "",
    region: "R2", createdBy: "Priya Sharma", createdAt: "2026-12-09T04:45:00.000Z", updatedAt: "2026-12-09T05:15:00.000Z",
  };
}
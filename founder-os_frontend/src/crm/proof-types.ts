// crm/proof-types.ts — dispatch proof + verified invoice QR types.

/** One batch line of a consumed dispatch proof (what went out, how much). */
export interface CrmProofItem {
  itemId: string;
  name: string;
  qty: number;
  unit?: string;
}

/** One attachment on a consumed dispatch proof — enough to draw a thumbnail
 *  and open the image/PDF in the shared big-view components. */
export interface CrmProofFile {
  id: string;
  kind: string;
  fileName: string;
  mime: string;
  size: number;
  /** Authed file route, never a raw KV key. */
  url: string;
  uploadedBy: string;
  createdAt: string | null;
}

/** Verified GST e-invoice QR fields. */
export interface CrmInvoiceQr {
  SellerGstin: string;
  BuyerGstin: string;
  DocNo: string;
  DocTyp: string;
  DocDt: string;
  TotInvVal: number;
  ItemCnt: number;
  MainHsnCode: string;
  Irn: string;
  IrnDt: string;
}

/** One consumed dispatch proof: invoice (required) + optional packing photos
 *  and transport/courier/packing-list documents. */
export interface CrmDispatchProof {
  id: string;
  invoiceId: string;
  /** True when this dispatch has verified GST QR metadata. */
  hasInvoiceQr?: boolean;
  /** Server redacted the invoice for this viewer. */
  invoiceRestricted?: boolean;
  /** True when the batch went out with the invoice gate off — `invoiceId` is
   *  a `no-invoice:` sentinel, not a file. */
  noInvoice?: boolean;
  beforeId: string | null;
  afterId: string | null;
  transportId: string | null;
  courierId: string | null;
  packingListId: string | null;
  /** Batch snapshot written at dispatch time — what went out in this batch. */
  items: CrmProofItem[];
  actor: string;
  day: string;
  createdAt: string | null;
  /** Resolved attachment metadata per slot (null when that slot was empty). */
  files?: {
    invoice: CrmProofFile | null;
    before: CrmProofFile | null;
    after: CrmProofFile | null;
    transport: CrmProofFile | null;
    courier: CrmProofFile | null;
    packingList: CrmProofFile | null;
  };
}

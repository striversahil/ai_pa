import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundleWorkerToFile } from './_bundle.mjs';
import { sqliteD1, insertRow } from './_sqlite-d1.mjs';

const FIX = join(import.meta.dirname, 'fixtures');
const mod = await import(await bundleWorkerToFile([
  ['extractVerifiedInvoice, parseGSTInvoiceQR, verifyInvoiceQr, validateGSTInvoice, allIrpKeys, listManagedIrpKeys, validatePublicKeyPem', 'modules/crm/invoice-qr/index.ts'],
  ['createInvoiceRecord, invoiceByIrn, requireUsableInvoice', 'modules/crm/invoice-qr/store.ts'],
  ['dispatchOrder', 'modules/crm/store-parts/io.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
]));

const pub = readFileSync(join(FIX, 'invoice-qr-public.pem'), 'utf8');
const token = readFileSync(join(FIX, 'invoice-qr-token.txt'), 'utf8').trim();
const keys = [{ kid: 'TEST-KEY-1', irp: 'test', validFrom: '2020-01-01', validTo: '2030-01-01', pem: pub }];
const bytes = (name) => {
  const b = readFileSync(join(FIX, name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const invoice = {
  SellerGstin: '07AAEFB0205C1ZE', BuyerGstin: '19AAKCS5874K1ZI', DocNo: 'BUI/26-27/1201',
  DocTyp: 'INV', DocDt: '19/12/2026', TotInvVal: 26054, ItemCnt: 1, MainHsnCode: '84314100',
  Irn: '4cf1b63e041fa32d638388616d78183ed08a36de40d0a4a3814442a3eb350e18', IrnDt: '2026-12-19 11:44:00',
};

test('GST QR parser returns the exact invoice fields and rejects malformed values', () => {
  assert.deepEqual(mod.parseGSTInvoiceQR(token), invoice);
  assert.throws(() => mod.parseGSTInvoiceQR('not-a-token'), /signed e-invoice/);
  assert.throws(() => mod.validateGSTInvoice({ ...invoice, Irn: 'bad' }), /64 hex/);
  assert.throws(() => mod.validateGSTInvoice({ ...invoice, SellerGstin: 'bad' }), /GSTIN/);
  assert.throws(() => mod.validateGSTInvoice({ ...invoice, DocTyp: 'CRN' }), /tax invoice/);
});

test('signed QR verification accepts a genuine token and rejects tampering', async () => {
  const ok = await mod.verifyInvoiceQr(token, keys);
  assert.deepEqual(ok.invoice, invoice);
  assert.equal(ok.keyId, 'TEST-KEY-1');
  const parts = token.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
  await assert.rejects(mod.verifyInvoiceQr(tampered, keys), /signature verification failed/);
  await assert.rejects(mod.verifyInvoiceQr(token, [{ ...keys[0], kid: 'OTHER' }]), /unknown e-invoice key/);
});

test('PDF rendering extracts and verifies the invoice QR, ignoring payment QRs', async () => {
  const r = await mod.extractVerifiedInvoice(bytes('invoice-qr-valid.pdf'), keys);
  assert.deepEqual(r.invoice, invoice);
  const mixed = await mod.extractVerifiedInvoice(bytes('invoice-qr-with-payment.pdf'), keys);
  assert.deepEqual(mixed.invoice, invoice);
});

test('invalid, tampered, QR-less and non-PDF uploads are rejected', async () => {
  await assert.rejects(mod.extractVerifiedInvoice(bytes('invoice-qr-tampered.pdf'), keys), /signature verification failed/);
  await assert.rejects(mod.extractVerifiedInvoice(bytes('invoice-qr-none.pdf'), keys), /No QR code/);
  await assert.rejects(mod.extractVerifiedInvoice(new TextEncoder().encode('hello').buffer, keys), /not a valid PDF/);
});

test('duplicate IRN is rejected at upload and invoice records must belong to the order', async () => {
  const { sql, db } = sqliteD1(['CrmDispatchInvoice', 'CrmDispatchProof', 'CrmSalesOrder', 'CrmSoItem', 'SoAttachment', 'core_log']);
  const prisma = {
    crmDispatchInvoice: {
      create: async ({ data }) => {
        const row = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));
        insertRow(sql, 'CrmDispatchInvoice', row);
        return row;
      },
      findFirst: async ({ where }) => sql.prepare('SELECT * FROM CrmDispatchInvoice WHERE irn=?').get(where.irn) ?? null,
      findUnique: async ({ where }) => sql.prepare('SELECT * FROM CrmDispatchInvoice WHERE invoiceId=?').get(where.invoiceId) ?? null,
    },
  };
  const record = { invoice, qrToken: token, keyId: 'TEST-KEY-1', pdfSha256: 'abc' };
  const row = await mod.createInvoiceRecord(prisma, { invoiceId: 'inv1', soId: 'so1', soNumber: 'SO-1', uploadedBy: 'owner', record });
  assert.equal(row.irn, invoice.Irn);
  assert.equal((await mod.invoiceByIrn(prisma, invoice.Irn))?.invoiceId, 'inv1');
  await assert.rejects(
    mod.createInvoiceRecord(prisma, { invoiceId: 'inv2', soId: 'so1', soNumber: 'SO-1', uploadedBy: 'owner', record }),
    /unique|constraint/i,
  );
  assert.equal((await mod.requireUsableInvoice(prisma, 'inv1', 'so1', 'SO-1')).invoiceId, 'inv1');
  await assert.rejects(mod.requireUsableInvoice(prisma, 'inv1', 'so2', 'SO-2'), /different sales order/);
});

test('dispatch is blocked without a verified invoice and succeeds with one', async () => {
  const { sql, db } = sqliteD1(['CrmSalesOrder', 'CrmSoItem', 'CrmDispatchProof', 'CrmDispatchInvoice', 'SoAttachment', 'core_log', 'CrmScheduleEvent']);
  sql.exec(`CREATE TABLE IF NOT EXISTS CrmScheduleEvent (
    id TEXT PRIMARY KEY, soId TEXT, soNumber TEXT, itemId TEXT, kind TEXT, fromDate TEXT, toDate TEXT,
    reason TEXT, actor TEXT, qty REAL, day TEXT, createdAt TEXT
  );
  DROP TABLE CrmDispatchProof;
    CREATE TABLE CrmDispatchProof (
      id TEXT PRIMARY KEY, soId TEXT NOT NULL DEFAULT '', soNumber TEXT NOT NULL DEFAULT '',
      invoiceId TEXT NOT NULL DEFAULT '', beforeId TEXT, afterId TEXT,
      items TEXT NOT NULL DEFAULT '[]', transportId TEXT, courierId TEXT, packingListId TEXT,
      actor TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL,
      UNIQUE(invoiceId), UNIQUE(beforeId), UNIQUE(afterId), UNIQUE(transportId), UNIQUE(courierId), UNIQUE(packingListId)
    );`);
  mod.initD1({ DB: db });
  insertRow(sql, 'CrmSalesOrder', { id: 'so1', soNumber: 'SO-1', lifecycle: 'scheduled', status: 'open', orderStatus: '', customerName: 'Acme', value: 100 });
  insertRow(sql, 'CrmSoItem', { id: 'it1', soId: 'so1', lineKey: 'l1', name: 'Pump', qty: 2, unit: 'pc', dispatchState: 'scheduled', tentativeDispatchDate: '2026-12-31', dispatchedQty: 0 });
  insertRow(sql, 'SoAttachment', { id: 'inv1', soNumber: 'SO-1', kind: 'invoice', fileName: 'invoice.pdf', mime: 'application/pdf', kvKey: 'k1', size: 100, uploadedBy: 'owner' });
  await assert.rejects(mod.dispatchOrder({ idOrSo: 'so1', entries: [{ itemId: 'it1', qty: 1 }], proof: { invoiceId: 'inv1' }, actor: 'owner', today: '2026-12-31' }), /no verified GST QR|verified GST QR/);
  insertRow(sql, 'CrmDispatchInvoice', { id: 'di1', invoiceId: 'inv1', soId: 'so1', soNumber: 'SO-1', sellerGstin: invoice.SellerGstin, buyerGstin: invoice.BuyerGstin, docNo: invoice.DocNo, docTyp: invoice.DocTyp, docDt: invoice.DocDt, totInvVal: invoice.TotInvVal, itemCnt: invoice.ItemCnt, mainHsnCode: invoice.MainHsnCode, irn: invoice.Irn, irnDt: invoice.IrnDt, qrToken: token, keyId: 'TEST-KEY-1', pdfSha256: 'abc', proofId: null, uploadedBy: 'owner' });
  // Use the test key in production registry only for this guard by monkey-patching the module's key list is not
  // needed here: the real official key rejects the test-signed token, so the dispatch must fail closed.
  await assert.rejects(mod.dispatchOrder({ idOrSo: 'so1', entries: [{ itemId: 'it1', qty: 1 }], proof: { invoiceId: 'inv1' }, actor: 'owner', today: '2026-12-31' }), /signature|key/);
  const item = sql.prepare('SELECT dispatchedQty, dispatchState FROM CrmSoItem WHERE id=?').get('it1');
  assert.equal(Number(item.dispatchedQty), 0);
  assert.equal(item.dispatchState, 'scheduled');
  await mod.dispatchOrder({ idOrSo: 'so1', entries: [{ itemId: 'it1', qty: 1 }], proof: { invoiceId: 'inv1' }, actor: 'owner', today: '2026-12-31', invoiceKeys: keys });
  const moved = sql.prepare('SELECT dispatchedQty, dispatchState FROM CrmSoItem WHERE id=?').get('it1');
  assert.equal(Number(moved.dispatchedQty), 1);
  assert.equal(moved.dispatchState, 'scheduled');
  const proof = sql.prepare('SELECT * FROM CrmDispatchProof WHERE invoiceId=?').get('inv1');
  assert.ok(proof?.id);
  assert.equal(sql.prepare('SELECT proofId FROM CrmDispatchInvoice WHERE invoiceId=?').get('inv1').proofId, proof.id);
});

test('owner-managed IRP keys merge over bundled keys and validate the PEM', async () => {
  await mod.validatePublicKeyPem(pub);
  await assert.rejects(mod.validatePublicKeyPem('not a key'), /public key/i);
  const { sql } = sqliteD1(['CrmIrpSigningKey']);
  insertRow(sql, 'CrmIrpSigningKey', {
    id: 'k1', kid: 'OWNER-KEY', irp: 'NIC IRP-1', validFrom: '2026-01-01', validTo: '2027-01-01',
    pem: pub, enabled: 1, source: 'owner', addedBy: 'root', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  const prisma = { crmIrpSigningKey: { findMany: async () => sql.prepare('SELECT * FROM CrmIrpSigningKey').all() } };
  const keys = await mod.allIrpKeys(prisma);
  assert.ok(keys.some((k) => k.kid === 'OWNER-KEY'));
  assert.ok(keys.some((k) => k.kid === 'CD01AC2B6E720CF0B9E048F1CCBC7509C766AF78'));
  assert.equal((await mod.listManagedIrpKeys(prisma))[0].enabled, true);
});

test('invoice details and PDF routes are authorised; the public file route rejects invoices', () => {
  const routes = readFileSync(join(import.meta.dirname, '..', '..', 'founder-os_backend', 'src', 'worker', 'routes', 'crm-attachments.ts'), 'utf8');
  const crm = readFileSync(join(import.meta.dirname, '..', '..', 'founder-os_backend', 'src', 'worker', 'routes', 'crm.ts'), 'utf8');
  assert.match(routes, /app\.get\('\/api\/crm\/orders\/:id\/proofs\/:proofId\/invoice'/);
  assert.match(routes, /app\.get\('\/api\/crm\/orders\/:id\/proofs\/:proofId\/invoice\/file'/);
  assert.match(routes, /requireDispatchInvoiceRead\(c\)/);
  assert.match(routes, /row\.kind \|\| ''\) === 'invoice'[\s\S]{0,120}403/);
  assert.match(crm, /requireDispatchInvoiceRead/);
  assert.match(crm, /canViewDispatchInvoice/);
  assert.doesNotMatch(crm, /const requireInvoice = v\.invoiceGate !== 'off'/);
  const mig = readFileSync(join(import.meta.dirname, '..', '..', 'founder-os_backend', 'migrations', '0303_crm_dispatch_invoice_qr.sql'), 'utf8');
  assert.match(mig, /"irn"\s+TEXT NOT NULL UNIQUE/);
  assert.match(mig, /fos_capture_CrmDispatchInvoice_created/);
  const keys = readFileSync(join(import.meta.dirname, '..', '..', 'founder-os_backend', 'src', 'modules', 'crm', 'invoice-qr', 'keys.ts'), 'utf8');
  assert.match(keys, /CD01AC2B6E720CF0B9E048F1CCBC7509C766AF78/);
  assert.match(keys, /validTo: '2027-05-01'/);
  const keyRoutes = readFileSync(join(import.meta.dirname, '..', '..', 'founder-os_backend', 'src', 'worker', 'routes', 'crm-irp-keys.ts'), 'utf8');
  assert.match(keyRoutes, /\/api\/settings\/crm-irp-keys/);
  assert.match(keyRoutes, /rootDenial/);
});

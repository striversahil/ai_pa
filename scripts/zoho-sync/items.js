// items.js — Zoho estimate line items for the Customer Master (mig 0219).
//
// The list call carries no line items, so each tick the worker names the
// estimates whose detail is stale (open rows whose last_modified_time moved,
// rows that just closed) — capped per tick — and this step fetches their
// detail, paced, and posts {items, customerId, totals}. Non-fatal: a failure
// here never fails the estimate sync (the next tick retries).
const { workerRequest } = require('../runner-lib');
const { API } = require('../../founder-os_backend/src/shared/sync-core/contract');
const { sleep } = require('../../founder-os_backend/src/shared/sync-core/zoho-net');
const { fetchEstimateDetail } = require('./fetch');

async function syncEstimateItems(estimates) {
  try {
    const rows = estimates.map((e) => ({
      id: e.estimate_id,
      modified: String(e.last_modified_time || ''),
      status: String(e.status || '').toLowerCase(),
    }));
    const { ids = [] } = await workerRequest(API.zohoEstimateItemsStale, { method: 'POST', body: { rows } });
    if (!ids.length) { console.log('zoho-sync/items: line items current'); return; }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const out = [];
    for (const id of ids) {
      try {
        const est = await fetchEstimateDetail(id);
        if (est) {
          out.push({
            id,
            modified: byId.get(id)?.modified || String(est.last_modified_time || ''),
            status: byId.get(id)?.status || String(est.status || ''),
            customerId: String(est.customer_id || ''),
            currency: String(est.currency_code || 'INR'),
            subTotal: Number(est.sub_total || 0),
            total: Number(est.total || 0),
            items: (est.line_items || []).map((li) => ({
              name: li.name, description: li.description, sku: li.sku, quantity: li.quantity,
              unit: li.unit, rate: li.rate, discount: li.discount, tax_percentage: li.tax_percentage,
              item_total: li.item_total,
            })),
          });
        }
      } catch (err) {
        console.warn(`zoho-sync/items: detail failed for ${id}: ${err.message}`);
      }
      await sleep(1200); // pace detail calls — never burst Zoho
    }
    if (out.length) await workerRequest(API.zohoEstimateItems, { method: 'POST', body: { rows: out } });
    console.log(`zoho-sync/items: line items stored for ${out.length}/${ids.length} estimates`);
  } catch (err) {
    console.warn(`zoho-sync/items: skipped this tick (${err.message})`);
  }
}

module.exports = { syncEstimateItems };

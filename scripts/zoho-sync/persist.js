// persist.js — all worker writes (D1 via /api/runner/*, Bearer SHARED_SECRET).
// No Zoho reads, no AI. Every function is a thin POST wrapper so the
// orchestrator reads as a pipeline: diff → persist → analyze.

const { workerRequest } = require('../runner-lib');
const { API } = require('../../founder-os_backend/src/shared/sync-core/contract');

// Estimates + max comment id per estimate + classifications (one call).
async function getDbState() {
  return workerRequest(API.zohoState);
}

async function getFingerprint() {
  return workerRequest(API.zohoFingerprint).catch(() => ({ fingerprint: null }));
}

async function postFingerprint(fingerprint) {
  return workerRequest(API.zohoFingerprint, {
    method: 'POST',
    body: { fingerprint },
  }).catch((err) => console.warn(`zoho-sync/persist: fingerprint store failed: ${err.message}`));
}

// Non-status metadata convergence. Status moves NEVER go through here —
// they use postStatusUpdates so conversion closes get ledger-credited.
// primaryOrg (first organization_id in the export) lets the worker reject a
// reordered org file, which would otherwise corrupt DB identities.
// Chunked (100/call): the worker applies upserts sequentially (~100-300ms
// each through the D1 shim), so a backlog-sized batch in one POST outruns the
// 90s runner timeout and aborts the whole tick (seen live 2026-09-29: ~600
// first-seen page-3+ rows killed the transitional pass mid-tick).
async function postMetadataUpserts(upserts, primaryOrg) {
  if (!upserts.length) { console.log('zoho-sync/persist: metadata unchanged'); return; }
  const CHUNK = 100;
  for (let i = 0; i < upserts.length; i += CHUNK) {
    await workerRequest(API.estimatesBulkUpsert, {
      method: 'POST',
      body: { estimates: upserts.slice(i, i + CHUNK), ...(primaryOrg ? { primaryOrg } : {}) },
    });
  }
  console.log(`zoho-sync/persist: metadata upserted ${upserts.length} (${Math.ceil(upserts.length / CHUNK)} calls)`);
}

// Status transitions (any direction). The worker route writes the status,
// credits accepted/confirmed closes into the telecalling ledger (idempotent),
// and broadcasts estimates + telecalling live events.
async function postStatusUpdates(transitions) {
  if (!transitions.length) return 0;
  await workerRequest(API.zohoStatus, {
    method: 'POST',
    body: { updates: transitions.map((t) => ({ estimateId: t.estimateId, status: t.to })) },
  });
  console.log(`zoho-sync/persist: ${transitions.length} status transitions synced`);
  return transitions.length;
}

// Stored comments (in-app Follow up notes + the historical Zoho thread) for
// the AI pass, as a Map estimateId → { comments, hasNew } in the Zoho comment
// shape sync-core reads. Every requested id gets a bucket (possibly empty) so
// selectWorkItems never counts a quiet estimate as a fetch failure. Zoho
// comments are no longer fetched or written (2026-12-07).
async function getStoredComments(estimateIds) {
  const ids = [...new Set(estimateIds)];
  const out = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const res = await workerRequest(API.zohoCommentsRead, {
      method: 'POST',
      body: { estimateIds: ids.slice(i, i + 200) },
    });
    const byEstimate = res?.byEstimate || {};
    for (const id of ids.slice(i, i + 200)) {
      out.set(id, { comments: Array.isArray(byEstimate[id]) ? byEstimate[id] : [], hasNew: false });
    }
  }
  return out;
}

async function postClassification(estimateId, classification) {
  await workerRequest(API.zohoClassification, {
    method: 'POST',
    body: { estimateId, classification },
  });
}

async function postLeadDetails(rows) {
  if (!rows.length) return null;
  return workerRequest(API.leadDetails, {
    method: 'POST',
    body: { rows },
  });
}

// Watermark: advances last-complete-sync only on a fully-complete pass.
async function advanceWatermark() {
  await workerRequest(API.estimatesBulkUpsert, {
    method: 'POST',
    body: { estimates: [], lastSyncAt: new Date().toISOString() },
  });
}

async function postSalesOrdersToday(snapshot) {
  await workerRequest(API.salesOrdersToday, {
    method: 'POST',
    body: snapshot,
  });
}

module.exports = {
  getDbState,
  getFingerprint,
  postFingerprint,
  postMetadataUpserts,
  postStatusUpdates,
  getStoredComments,
  postClassification,
  postLeadDetails,
  advanceWatermark,
  postSalesOrdersToday,
};

#!/usr/bin/env node
/**
 * data-health-runner.js — nightly "is anything missing?" check.
 *
 * Asks the Worker to check every enquiry, quotation and order
 * (founder-os_backend/src/modules/monitoring/data-health-checks.ts) and posts to
 * Slack when something is wrong. A quiet night posts nothing; a check that
 * could not run fails the job, which alerts from the workflow.
 *
 * Env: WORKER_URL, SHARED_SECRET, SLACK_WEBHOOK_URL.
 */
const MAX_LINES = 15;

function slackText(report) {
  const { fresh, known } = report;
  if (!fresh.length) return '';
  const lines = fresh.slice(0, MAX_LINES).map((p) => `• ${p.label}`);
  if (fresh.length > MAX_LINES) lines.push(`…and ${fresh.length - MAX_LINES} more`);
  const tail = known.length ? `\n${known.length} older problem${known.length === 1 ? '' : 's'} still open.` : '';
  return `⚠️ Nightly data check found ${fresh.length} new problem${fresh.length === 1 ? '' : 's'}:\n${lines.join('\n')}${tail}`;
}

async function main() {
  const { requireEnv, workerRequest } = require('./runner-lib');
  requireEnv(['WORKER_URL', 'SHARED_SECRET', 'SLACK_WEBHOOK_URL']);
  const report = await workerRequest('/api/runner/data-health', { method: 'POST' });
  console.log(`Checked ${report.enquiries} enquiries and ${report.quotes} quotations: ${report.fresh.length} new, ${report.known.length} known problems.`);
  const text = slackText(report);
  if (!text) return;
  const res = await fetch(process.env.SLACK_WEBHOOK_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Slack refused the alert: HTTP ${res.status}`);
}

module.exports = { slackText };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });

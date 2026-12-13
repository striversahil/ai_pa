-- 0226_drop_dead_automations.sql — remove retired/duplicate automation registry
-- rows so they stop rendering as blocks in the root /automations console.
--
-- Eight slugs go (founder decision, 2026-12-13):
--   zoho-sent-analyzer        orphan row — GH runner; dashboard is the Sales → Analyzer tab
--   whatsapp-digest           orphan row — GH runner (*/5); no dashboard
--   email-brain-index         orphan row — GH runner (*/30); no dashboard
--   morning-brief             orphan row — GH runner (daily); no dashboard
--   eod-summary               GH runner (daily); no dashboard
--   telecalling-enquiry-to-dpp rule that never fired; no dashboard
--   neodove-telecaller-report orphan row — native 5-min refresh; no registered dashboard
--   dpp-prices-dashboard      rule that never fired; dashboard retired
--
-- None of these is read by a GH runner: the runners only call /api/runner/*.
-- The three that were still in registry-worker RULES (eod-summary,
-- telecalling-enquiry-to-dpp, dpp-prices-dashboard) also dropped their RULES
-- entry in the same change, so AutomationRegistry.load() can no longer
-- re-create any of the eight.
--
-- The rows are re-creatable only from code, so this is one-way. A pre-delete
-- dump lives in /tmp/opencode/dropped_automations_backup.json (session-local).

DELETE FROM AutomationRun WHERE automationId IN (
  SELECT id FROM Automation WHERE slug IN (
    'zoho-sent-analyzer', 'whatsapp-digest', 'email-brain-index', 'morning-brief',
    'eod-summary', 'telecalling-enquiry-to-dpp', 'neodove-telecaller-report',
    'dpp-prices-dashboard'
  )
);

DELETE FROM Automation WHERE slug IN (
  'zoho-sent-analyzer', 'whatsapp-digest', 'email-brain-index', 'morning-brief',
  'eod-summary', 'telecalling-enquiry-to-dpp', 'neodove-telecaller-report',
  'dpp-prices-dashboard'
);

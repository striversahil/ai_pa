# sync-core — shared runner identity constants

`contract.js` is the one plain-node module the GitHub-Actions runners import for
endpoint paths and Setting keys (today only `scripts/linkedin-daily-runner.js`,
for `API.linkedinBatch`). It is framework-free plain JS + JSDoc so both the
runners (`require`) and the Worker bundle can read the same strings; Worker
routes mirror `contract.js`, never the reverse.

The Zoho estimate/CRM sync modules that used to live here (`zoho-auth`,
`zoho-net`, `zoho-orgs`, `zoho-dates`, `zoho-comments`, `estimate-changes`) were
deleted with the provider on 2026-12-16, together with `scripts/zoho-sync/`,
`zoho-sent-runner.js` and `crm-runner.js`. Sales reads local quotations, the
Analyzer reads `/api/core-quotes`, and the dispatch floor is written by Accept.

| File | Owns |
|---|---|
| `contract.js` | Every shared identity: worker endpoint paths, KV keys, Setting keys, CRM stage vocabulary (the Zoho status sets in it are legacy history values). |
# Human Resources

HR delegation task list + fixed/variable/field-staff expense tracker + daily-item inventory. Deterministic, no LLM.
Tasks are ad-hoc (created with an assignee, due date/time and priority); there
is no recurring template or rollover engine. Expenses are a ledger classified as
`fixed`, `variable` or `field_staff` (field staff expenses are recorded as a filter,
not tied to a roster member). The dashboard keeps the selected-month summary and
month arrays, and also ships `expenses.all` (every non-deleted row, date-desc) so the
Expenses tab reconciles all months with its own month filter (default All months).

Files:

- `index.ts` — dashboard data provider (`GET /api/automations/human-resources/data`).
- `service.ts` — roster, delegated tasks, expense ledger, office fund ledger, dashboard aggregation,
  `resolveSelfHumanResourcesMember` (login → roster matching).
- `delegation.ts` — employee-facing board: scoped reads, self-created tasks, ownership
  guards, manager extras (team day cards, activity feed, logins).
- `delegation-parse.ts` — pure section/day/"needs an update today"/reopen rules
  (mirrors `founder-os_frontend/src/hr/delegation.ts`).
- `task-logs.ts` — append-only task journal writer + queries (`latestDoneDates` powers the
  completion-date window).
- `task-json.ts` — shared HrTask / HrTaskLog JSON mappers (dashboard + board).
- `inventory.ts` — daily-item catalog, stock movement ledger, derived stock levels, the
  category board and optional stock-in expenses (`inventory-summary.ts` = the shared roll-up).
- `leaves.ts` — leave register: HR-recording, row JSON, overlap/working-day validation shared with employee applications.
- `leave-requests.ts` — employee leave applications: apply, withdraw, HR approve/reject, HR queue + dashboard pending badge.
- `leave-requests-parse.ts` — pure application rules (duration, date window, mandatory purpose, rejection note, day maths).
- `hiring-positions.ts` — hiring kit: positions with any number of JD / SOP documents (D1 metadata).
- `hiring-positions-parse.ts` — pure position-name/PDF validation shared with the route layer.
- `employee-codes.ts` — `BUI-NNN` employee-code generator + unique-conflict retries.
- `cache.ts` — dashboard cache key + invalidation.
- `parse.ts` — pure date/time/money/input validators and task-overdue logic.
- `types.ts` — shared row and input types.
- `rule.json` — manual-trigger handler automation, scope `human-resources`.

## Concepts

- **HumanResourcesMember** — HR roster row (`name, email, phone, designation, order, deleted`).
  HR/MIS users manage it from the dashboard; the data payload exposes names/designations.
- **HumanResourcesTask** — one delegated task (`title, description, assignedToId,
  dueDate YYYY-MM-DD, dueTime HH:mm, priority, status pending|in_progress|done, remark`).
  Overdue is derived at read time (`dueDate < today`, or same day after `dueTime`) and is
  never written into `status`.
  **Completed · last 30 days** is keyed on the task's latest `status='done'` journal row
  (fallback `updatedAt`), never on `dueDate` — a task due months ago but completed today
  still appears. Both the HR dashboard bucket and the delegation board apply the same
  window (`latestDoneDates` in `task-logs.ts`).
  **Reopening** a done task (`done → pending|in_progress`) requires a non-empty `remark`;
  `reopenRequiresReason` (`delegation-parse.ts`) rejects it with `400` on both PATCH paths,
  and the reason is stored as the remark on the status journal row (visible in history).
  **Completion stamp** — `taskJson` exposes `completedAt` (latest `status='done'` journal row,
  `updatedAt` fallback) on every task. Cards + the history modal label it Before time /
  On time / Late by … against `dueDate` (+`dueTime`; date-only is due end of day). Display-only:
  the backend ships the timestamp, `completionTiming` (frontend `hr/delegation.ts`) classifies it.
  **Progress remarks** are explicit saves — the card writes one `kind='remark'` journal row per
  Save/Enter (never on blur), dated to the IST day, so a task's history is a per-day progress trail.
- **HumanResourcesExpense** — one ledger row (`title, expenseType fixed|variable|field_staff,
  category, amount, expenseDate, expenseMonth, paymentMode, notes`).
- **HumanResourcesFundTxn** — one funding top-up HR receives (`title, amount, txnDate,
  notes`). Office balance = lifetime top-ups − lifetime `fixed`+`variable` expenses
  (`field_staff` never touches the balance). Derived at read time, never stored.
- **HumanResourcesInventoryCategory** — one board column (`name, nameKey` unique, `order`,
  `active`, `isBoard`). Seeded by mig 0198 (Pantry/Cleaning/Stationery/Office supplies pinned).
  It is edited from Inventory → Categories (`POST/PATCH/DELETE
  /api/human-resources/controller/inventory-categories[/:id]`) and ships on the inventory
  snapshot (`inventory.categories[]`), never in `listLookups()`. Deleting a category that still
  holds items is refused (409 + count); `?moveTo=<id>` re-homes them first and then hard-deletes.
- **HumanResourcesInventoryItem** — daily-use stock item (`name, categoryId, category, unit,
  reorderLevel, unitCost, notes, order, deleted`). `categoryId` is the live link; `category` is
  the display copy kept in step on rename/move. Current quantity is derived from transactions.
  `inventory-summary.ts#inventorySummary` (mirrored by the frontend `hr/inventory.ts`) is the ONE
  roll-up for the tab's KPI strip and the per-category columns.
- **HumanResourcesInventoryTxn** — stock ledger row (`itemId, txnType opening|purchase|consumption|adjustment,
  quantity, txnDate, txnMonth, notes, expenseId, createdBy, deleted`). Stock-in can optionally
  create a linked expense.
- **HumanResourcesHiringPosition** — one hiring-kit position/job title (`name`, normalised
  `nameKey` unique, optional `videoUrl` walkthrough). Positions can be imported from employee
  designations.
- **HumanResourcesPositionDoc** — one JD, SOP or questionnaire document for a position
  (`positionId, kind jd|sop|questionnaire, title, fileName, mime, size, kvKey, uploadedBy`).
  A position can hold any number of each kind (plain index on `(positionId, kind)`, no
  unique constraint);
  PDF bytes live in `CHAT_FILES` KV under `hrdocs/<uuid>.pdf`, served session-gated at
  `/api/human-resources/position-docs/:id/file`. Removing a document deletes its KV object.

## Access

- `human-resources` scope and MIS/root: complete dashboard access — every task, the full
  roster, all expenses and all inventory. HR users can create/assign/delete tasks, manage
  the roster, edit/delete any expense, add/edit inventory items, adjust stock and delete
  stock movements.
- Stock quantity is never edited directly; it is derived from the movement ledger.
- **Delegation board (`/delegation`) is for every approved login** — no `human-resources`
  scope required. `GET /api/delegation/board` scopes itself server-side: a non-manager only
  ever receives rows assigned to their own roster member (`linked=false` → empty board with
  a "ask HR to link your login" hint). HR/MIS holders additionally get `roster`, `team`,
  `activity` and `logins` in the same payload.
- Employees may always change `status` + `remark` on their own tasks; content fields
  (`title, description, dueDate, dueTime, priority`) only on `origin='self'` tasks they
  created. Deleting is limited to self-created tasks. Re-assignment is manager-only.

## Endpoints

- `GET /api/automations/human-resources/data?month=YYYY-MM`
- `GET/POST/PATCH/DELETE /api/human-resources/members` (HR/MIS)
- `POST /api/human-resources/tasks` (HR/MIS)
- `PATCH /api/human-resources/tasks/:id` (HR/MIS: all fields)
- `DELETE /api/human-resources/tasks/:id` (HR/MIS)
- `POST /api/human-resources/expenses`
- `PATCH/DELETE /api/human-resources/expenses/:id` (HR/MIS)
- `POST /api/human-resources/fund-topups` (any signed-in user; same as expenses)
- `PATCH/DELETE /api/human-resources/fund-topups/:id` (creator or HR/MIS)
- `GET /api/human-resources/inventory/items`
- `POST/PATCH/DELETE /api/human-resources/inventory/items` (HR/MIS)
- `GET /api/human-resources/inventory/items/:id/transactions`
- `POST /api/human-resources/inventory/transactions` (purchase/consumption/adjustment by HR/MIS)
- `DELETE /api/human-resources/inventory/transactions/:id` (HR/MIS)
- `GET/POST /api/human-resources/hiring-positions` (HR/MIS)
- `POST /api/human-resources/hiring-positions/import` (seed from employee designations)
- `PATCH/DELETE /api/human-resources/hiring-positions/:id` (HR/MIS; PATCH accepts `name` and/or `videoUrl`)
- `POST /api/human-resources/hiring-positions/:id/docs` (multipart `kind` + PDF, appends a document)
- `DELETE /api/human-resources/position-docs/:id` (deletes one document + its PDF)
- `GET /api/human-resources/position-docs/:id/file` (inline PDF, HR/MIS session)
- `GET /api/delegation/board?date=YYYY-MM-DD` (any signed-in user; self-scoped)
- `POST /api/delegation/tasks` (employee self task, or HR assignment when `assignedToId` is sent by HR/MIS)
- `PATCH /api/delegation/tasks/:id` (status/remark always; content on own self tasks)
- `DELETE /api/delegation/tasks/:id` (own self tasks; HR/MIS any task)
- `GET /api/delegation/tasks/:id/logs` (journal, self-scoped)
- `PUT /api/delegation/members/:id/login-email` (HR/MIS — links a roster member to a login)

## Leave applications (migration 0153)

Every roster member may apply for leave from the sidebar **Leave** page
(`/leave`, any approved login, self-scoped server-side): `full_day`, `half_day`
(0.5 day) or `short` (a recorded time window — no pay effect), for any date,
with a **mandatory purpose**. Applications are rows on the same
`HumanResourcesLeave` table as HR records, so attendance + payroll keep one
source of truth. `status` starts `pending`; HR decides in HR → Leaves &
holidays and **a rejection always carries a note** the employee reads. Nobody
decides their own request (root excepted). **Only `approved` rows count** in
attendance auto-marking and payroll; HR's "Record leave" path still creates the
row already approved. The HR tab badge is the pending count.

- `GET /api/human-resources/leave-requests?status=pending|approved|rejected|all` (HR/MIS, month-free)
- `POST /api/human-resources/leave-requests/:id/decide` `{action:approve|reject, note}` (rejection note required)
- `GET /api/leave/mine` (any approved login, self-scoped — `linked=false` when the login has no roster row)
- `POST /api/leave/requests` (employee applies for their own roster member)
- `POST /api/leave/requests/:id/cancel` (withdraw own pending request)

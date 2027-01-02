# Workflow Automation — Complete Gap Analysis and Revised Roadmap

I went back through your original requirements, the previous implementation, the Git history, the backend execution engine, the frontend builder, the existing Operations Platform plans, and the current official n8n and Make documentation.

> **Conclusion:** We have built a functional workflow builder, but we haven't yet completed the automation platform you originally envisioned.

The earlier implementation covered most of the visible features. However, several underlying capabilities are incomplete, particularly around data movement, execution reliability, task management, SLA intelligence, debugging, and replacing the Ops Console.

I would reopen all four phases for an acceptance audit, with most of the remaining engineering concentrated in Phases 2 and 3.

## Contents

1. [What you originally wanted](#1-what-you-originally-wanted)
2. [What n8n and Make actually do](#2-what-n8n-and-make-actually-do)
3. [Honest assessment of our implementation](#3-honest-assessment-of-our-implementation)
4. [Phase 1 — Editor basics](#4-phase-1--editor-basics)
5. [Phase 2 — The n8n-style automation engine](#5-phase-2--the-n8n-style-automation-engine)
6. [Testing, debugging and execution history](#6-testing-debugging-and-execution-history)
7. [Phase 3 — Task tracker and SLA platform](#7-phase-3--task-tracker-and-sla-platform)
8. [Timers, reliability and duplicate prevention](#8-timers-reliability-and-duplicate-prevention)
9. [Replacing the Ops Console](#9-replacing-the-ops-console--the-largest-migration-gap)
10. [Phase 4 — Organization and delegation](#10-phase-4--organization-and-delegation)
11. [Versioning and publishing](#11-versioning-and-publishing)
12. [Analytics and monitoring](#12-analytics-and-monitoring)
13. [Recommended architecture](#13-the-architecture-i-recommend)
14. [Revised implementation roadmap](#14-revised-implementation-roadmap)
15. [What I would prioritize immediately](#15-what-i-would-prioritize-immediately)
16. [Decisions needed from you](#16-decisions-i-need-from-you-before-implementation)
17. [Final assessment](#final-assessment)

---

## 1. What you originally wanted

Your original idea was considerably bigger than creating a visual workflow editor.

I found two earlier documents in your repository that explain the broader vision:

- `NOTIFICATION_TASK_WORK_SLA.md`
- `OPERATIONS_PLATFORM_PLAN.md`

The second document contains a particularly important statement:

> For every transaction in the CRM, what resolved it — and how do we know?

That is the connection between your original operations infrastructure and the n8n-style builder.

You want Founder OS to become a system where you can independently define:

- What should happen when something changes in the CRM.
- Who should be responsible.
- How long they have to complete their responsibility.
- What conditions determine the next action.
- Who should be notified.
- Who should intervene if something goes wrong.
- Whether the automation actually achieved its intended outcome.

And you want to configure this visually, without requiring a developer to implement every new business rule.

### The actual product vision

**The workflow builder should become the control centre for CRM business behaviour.** The existing CRM modules provide the data and actions. The workflow platform coordinates them.

---

## 2. What n8n and Make actually do

I reviewed their current official documentation, including editor behaviour, execution, data mapping, branching and recovery.

| Capability | n8n | Make | Our current implementation |
|---|---|---|---|
| Visual canvas | Advanced | Advanced | Available |
| Searchable node library | Yes | Yes | Available |
| Node input and output inspection | Detailed | Detailed | Basic |
| Expression mapping | Advanced | Advanced | Limited |
| Structured data between nodes | Yes | Yes | Partial |
| Individual item processing | Yes | Yes | Partial |
| Multiple simultaneous matching routes | Supported | Supported through ordered routes | Missing |
| Combining independent branches | Yes | Aggregation tools | Limited |
| Reusable test data | Yes | Yes | Basic JSON |
| Partial execution | Yes | Yes | Simulation |
| Debug previous executions | Yes | Execution inspection | Limited |
| Error recovery | Advanced | Advanced | Basic |
| Versioned publishing | Yes | Scenario versioning | Available |
| Execution-level diagnostics | Detailed | Detailed | Partial |

### Official references reviewed

**n8n**

- Workflow components and canvas
- Working with nodes
- Data mapping interface
- Data structure
- Item linking
- Expressions
- Manual, partial and production executions
- Data pinning
- Debugging executions
- Merge behaviour
- Saving and publishing

**Make**

- Data mapping
- Router
- Iterator
- Aggregator
- Incomplete executions and recovery

The biggest lesson from these platforms is that their strength comes from their **execution and data models**. The visual canvas makes that functionality accessible.

We should follow the same principle using our own CRM infrastructure, branding, components and code.

---

## 3. Honest assessment of our implementation

I compared the implementation before the workflow project, commit `84082c76`, with the current implementation, commit `1bb3d3c8`.

The project changed **45 files**, adding approximately **1,880 lines** and removing **252**.

However, several capabilities reported as completed in Phase 2 already existed in some form before we started, including scheduled execution, conditions, loops, sub-workflows and publication. They were extended, but they still need deeper implementation.

### Overall progress

These percentages are my engineering assessment against your intended product experience, rather than automated test scores.

| Phase | Estimated completeness | Assessment |
|---|---|---|
| Phase 1 — Editor basics | 85% | Mostly functional |
| Phase 2 — n8n-style experience | 55% | Functional foundation |
| Phase 3 — Tasks, SLA and notifications | 35% | Significant work remaining |
| Phase 4 — Organization and delegation | 65% | Basic management functional |
| Operational migration | 0% switched | Infrastructure prepared |
| **Overall product vision** | **Approximately 55–60%** | **Foundation built** |

The previous 2,208 passing automated checks are valuable regression evidence. They don't establish that the entire intended product experience is complete.

---

## 4. Phase 1 — Editor basics

### 4.1 Original requirements audit

| Requirement | Status | Findings |
|---|---|---|
| Delete selected nodes | ✅ Complete | Connected edges are removed |
| Backspace support | ✅ Complete | Implemented |
| Delete connections | ✅ Complete | Includes keyboard deletion |
| Ctrl+D / Cmd+D | ✅ Complete | Copies settings and internal references |
| Protect browser shortcuts | ✅ Complete | Canvas shortcut handled |
| Prevent shortcuts while typing | ✅ Complete | Input and editable controls excluded |
| Undo/redo | ✅ Complete | 40-frame editing history |
| `{{ }}` expressions | 🟡 Partial | Basic paths and formatting |
| Read upstream node outputs | 🟡 Partial | Depends on available execution path |
| Live preview | 🟡 Partial | CRM or JSON preview |
| Clear expression errors | 🟡 Partial | Runtime errors exist; publication validation incomplete |
| Preview matches actual execution | 🟡 Partial | Demonstrated for some nodes, inconsistent for others |

### 4.2 A real defect I reproduced

I performed a read-only, in-memory diagnostic using the existing workflow interpreter.

Consider this expression:

```text
{{nodes.clock.alerts.0.body}}
```

The SLA simulation returned:

```text
Reminder Review
```

However, the actual SLA execution helper returned an output containing:

```json
{
  "due": "2027-01-02T07:00:00.000Z",
  "done": ["reminder", "breach", "escalation"]
}
```

The same expression consequently failed with:

```text
Missing field: nodes.clock.alerts.0.body
```

**The underlying issue is that simulation and execution produce different output structures.**

This directly violates your original Phase 1 acceptance criterion:

> I can map a field from one node into another and see the real value both in the preview and in the executed run.

The quotation-to-task example works. That does not guarantee that every supported combination works.

Relevant implementation: `engine.ts`, `delivery.ts`

### 4.3 Expressions require a second development pass

Currently, expressions support:

```text
{{client}}
{{nodes.n0.records.0.client}}
{{item.phone}}
{{total | multiply:1.18 | number}}
```

These are useful, but insufficient for substantial business automation.

#### Missing expression capabilities

- Conditional values.
- Fallback values when a field is empty.
- Date addition and subtraction.
- Working-day calculations.
- Date differences.
- Array filtering and aggregation.
- String manipulation.
- Explicit number, Boolean and date conversions.
- Current employee and organizational references.
- Structured object and array outputs.
- Accessible references using human-readable node names.
- Predictable handling of missing or optional fields.

For example, we should eventually support operations equivalent to:

- Customer name, otherwise company name
- Quotation total × 1.18
- Current date + 3 working days
- Assigned employee's reporting manager
- Total value of all matching quotations

These should be implemented through safe, bounded CRM functions. We don't need arbitrary JavaScript execution to achieve this.

### 4.4 Broken references are not detected sufficiently early

I also confirmed that strict graph validation currently accepts an expression referencing a deleted node. For example:

```text
{{nodes.removed.result}}
```

The graph can pass structural validation despite the reference being invalid.

#### Required improvements

Before publishing, the system should verify:

- Referenced nodes exist.
- Referenced nodes are actually upstream.
- Referenced outputs exist.
- The value has the correct type.
- Required fields are available.
- A branch can produce the referenced value.
- Required recipients are valid.

Errors should identify the exact node and field.

### 4.5 Additional editor improvements

These are quality-of-life improvements inspired by n8n, beyond your original mandatory keyboard requirements.

- Ctrl+C / Ctrl+V.
- Ctrl+X.
- Ctrl+S.
- Automatic draft recovery.
- Insert a node between two existing nodes.
- Disable a node temporarily.
- Execute from a selected node.
- Automatically arrange nodes.
- Group related nodes.
- Collapse complex sections.
- Find a node within a large workflow.
- Rename nodes without breaking expressions.
- Warn before replacing an existing connection.

### Revised Phase 1 completion criteria

I should be able to build:

```text
Quotation
   ↓
Find customer
   ↓
Find employee
   ↓
Calculate deadline
   ↓
Create task
   ↓
Read the created task's ID
   ↓
Notify employee
```

Every intermediate value should be inspectable, mappable and consistent between preview and execution.

---

## 5. Phase 2 — The n8n-style automation engine

This is where the most important technical improvements are required.

### 5.1 Node configuration experience

Currently we have:

- Canvas.
- Searchable node library.
- Input, Settings and Output tabs.
- Drag-and-drop mapping.
- Step simulation.
- Whole-workflow simulation.

However, the inspector is essentially a narrow configuration sidebar. The n8n experience makes it possible to understand the input, configuration and resulting output together.

#### Recommended interaction model

```text
┌───────────────────────────────────────────────────────────────────┐
│ Create Task                     Test Step              Close      │
├────────────────────┬──────────────────────┬───────────────────────┤
│ INPUT              │ PARAMETERS           │ OUTPUT                │
│                    │                      │                       │
│ ▾ Quotation        │ Task title           │ ▾ Created Task        │
│   Number           │ Follow up {{client}} │   ID: T-1042          │
│   Client           │                      │   Status: OPEN        │
│   Total            │ Assign to            │   Employee: Rahul     │
│                    │ Salesperson          │   Due: Tomorrow       │
│ ▾ Customer         │                      │                       │
│   Phone            │ Due after            │ Execution: Success    │
│   District         │ 4 working hours      │ Duration: 122 ms      │
│                    │                      │                       │
└────────────────────┴──────────────────────┴───────────────────────┘
```

The inspector should support:

- Schema view.
- Table view.
- JSON view.
- Search within input and output.
- Selecting individual records from a multi-record result.
- Copying values.
- Pinning test data.
- Showing which fields changed.
- Showing actual action results.
- Navigating to the originating CRM record.

### 5.2 Data flow between nodes

This is one of the biggest missing foundations.

n8n works with structured items and tracks their relationships across nodes. Make works with bundles, iterators and aggregators.

Our current implementation primarily uses:

```text
Current CRM record
+ Variables
+ Previous node snapshots
+ Current loop item
```

This works for simple workflows. It becomes difficult to reason about when processing several records, branches, nested loops and chained actions.

#### Example

Suppose I build:

```text
Find all overdue quotations
        ↓
For each quotation
        ↓
Find its customer
        ↓
Find its salesperson
        ↓
Create a follow-up task
```

The system must preserve which:

- Quotation originated the iteration.
- Customer belongs to that quotation.
- Employee was responsible.
- Task was created.
- Notification relates to that task.

At present, the execution context does not provide a complete item-linking model.

#### Required implementation

Every significant node should have a standard output contract containing:

- Output records.
- Record count.
- CRM record identity.
- Parent record relationship.
- Execution metadata.
- Success or failure information.
- Relevant action receipts.

For example, a Create Task node should return something equivalent to:

```json
{
  "id": "T-1042",
  "title": "Follow up Aster Works",
  "assigneeId": "EMP-104",
  "status": "OPEN",
  "dueAt": "2027-01-04T10:00:00Z",
  "created": true
}
```

Currently, the task action exposes primarily its body and employee, with the task ID embedded in a receipt string. That severely limits downstream automation.

Reference: `actions.ts`

### 5.3 CRM triggers

The current implementation supports nine CRM data sources:

| Source | Available |
|---|---|
| CRM tasks | ✅ |
| Quotations | ✅ |
| Customers | ✅ |
| Leads | ✅ |
| Enquiries | ✅ |
| Sales orders | ✅ |
| Dispatch | ✅ |
| Payments | ✅ |
| Inbox | ✅ |

And five trigger modes:

- Created.
- Updated.
- Field changed.
- Scheduled.
- Manual.

This is a good foundation. However, your CRM already contains a much richer business-event infrastructure through `core_log`.

The visual workflow runner currently consumes database-change observations, while the Ops dispatcher separately processes business events.

#### Missing business-event triggers

We should make appropriate existing business events directly selectable.

**Sales**

- Quotation sent.
- Quotation accepted.
- Quotation declined.
- Quotation escalated.
- Follow-up missed.
- Customer assigned.
- Sales order created.

**Procurement**

- Rate requested.
- Rate received.
- Procurement assigned.
- Management intervention requested.
- Sourcing responsibility overdue.

**CRM and dispatch**

- Commitment created or changed.
- Dispatch scheduled.
- Dispatch delayed.
- Dispatch completed.
- Order cancelled.

**Tasks**

- Assigned.
- Acknowledged.
- Started.
- Blocked.
- Reassigned.
- Completed.
- Reopened.
- SLA breached.

**Other relevant CRM domains**

- Payment overdue.
- Payment received.
- Leave approved.
- Attendance exception.
- Accounts responsibility missed.

Each event needs to be verified against the existing event catalogue and actual producers before being offered. We should reuse the CRM's event infrastructure rather than create an additional event system.

### 5.4 CRM action nodes

Our current CRM-native actions are significantly more limited than the trigger library.

Currently available:

- Create task.
- Notify employee.
- Search CRM records.
- Fill selected empty customer or lead fields.
- Set output.
- Request approval.
- Run another workflow.

#### Missing high-value CRM actions

| Category | Recommended actions |
|---|---|
| Task | Assign, reassign, acknowledge, complete, reopen, cancel |
| SLA | Start, pause, resume, cancel, recalculate |
| Escalation | Open, escalate further, assign intervention, resolve |
| Notification | Notify user, team, department, manager, owner |
| Customer | Find linked records and update approved fields |
| Enquiry | Assign responsibility and update approved lifecycle fields |
| Quotation | Create follow-up, assign owner, request intervention |
| Sales order | Create responsibility against an order or line |
| Approval | Request, approve, reject, time out |
| Data | Transform, filter, calculate, aggregate, deduplicate |

These must invoke the CRM's existing domain services and permission checks. Direct unrestricted database updates would break the existing business rules.

### 5.5 CRM search is currently incomplete

I discovered an important limitation in `records.ts`.

General CRM searches inspect only the latest 100 candidate records, except direct ID lookups. Consider:

> Find all pending quotations belonging to Aster Works

If the customer has a matching quotation outside the latest 100 quotation records, the workflow can incorrectly report zero results. A workflow could consequently skip creating a necessary task or sending a reminder.

#### Required correction

- Search across the complete authorized dataset.
- Apply supported filters at database level.
- Support pagination and continuation.
- Allow explicit sorting.
- Distinguish no results from truncated results.
- Support related-record lookups.
- Return accurate matching counts where required.
- Handle large result sets without exceeding Worker limits.

**This is a correctness issue, not merely a performance improvement.**

### 5.6 Conditions and branching

Currently implemented:

- If/else.
- AND/OR.
- Nested condition groups.
- Received/timeout branches.
- Selected error branches.

#### Missing: Make-style router

At present, an output port connects to one destination. Connecting another destination replaces the previous connection.

We need a router capable of executing multiple matching routes. For example:

> _[Example diagram not included in the source text]_

All relevant paths should execute with deterministic ordering and independent status tracking.

#### Additional control-flow nodes

- Switch.
- Router.
- Filter.
- Fallback route.
- Stop workflow.
- Stop current branch.
- Explicit failure.
- Continue on recoverable error.
- Wait for all branches.
- Wait for any branch.

Independent branches can initially execute sequentially, as Make's router does. True concurrent execution can be introduced only where required.

### 5.7 Merge functionality is incomplete

Our existing Merge node supports:

- Joining mutually exclusive branches.
- Appending two arrays.
- Matching array records by a field.

This is useful, but it is not a full independent-branch merge. The current implementation expects both arrays to have already been produced on the same executed path.

Reference: `steps.ts`

#### Required merge modes

- Append.
- Match by field.
- Match by position.
- Combine selected fields.
- Wait for all active branches.
- Continue after the first successful branch.
- Handle empty branches.
- Define duplicate-field behaviour.
- Aggregate results by customer, employee or department.

A merge must remain durable if one branch waits for several days.

### 5.8 Loop processing

We have functional For each processing and batching. However, we still need:

- Array selection from any valid upstream node.
- Nested loop context restoration.
- Results collected across iterations.
- Per-item success and failure.
- Retry only failed items.
- Skip invalid items.
- Stop or continue policies.
- Loop progress.
- Clear distinction between an individual item and a batch.
- Configurable execution limits.

#### Missing aggregator node

For example:

```text
Find overdue tasks
        ↓
Group by employee
        ↓
Count overdue tasks
        ↓
Create one summary per employee
        ↓
Notify each employee once
```

This would prevent ten pending tasks from producing ten separate notifications unnecessarily. It is a fundamental capability for your CRM.

---

## 6. Testing, debugging and execution history

### 6.1 Simulation versus real execution

The current buttons are:

- Test step.
- Test workflow.

Both primarily simulate execution. A simulation is valuable because it avoids side effects, but it cannot prove that an action would successfully execute. For example:

- A recipient may no longer be active.
- A record may have changed.
- The task may already exist.
- An employee may have no linked login.
- An update may be rejected by domain validation.
- An action may fail after being reserved.

#### Recommended testing modes

| Mode | Behaviour |
|---|---|
| Preview | Resolve expressions using available input |
| Test step | Execute selected logic with prepared upstream data |
| Simulate workflow | Run all decision logic without persistent actions |
| Isolated execution | Execute real CRM services against isolated test data |
| Live execution | Execute the published workflow with authorized CRM data |

Staging should retain its existing restrictions against live delivery. Real action verification should use an isolated environment.

### 6.2 Pinning test data

Currently, JSON fixtures and selected CRM records are temporary. We need reusable test cases for each workflow. For example:

1. Customer with linked quotation
2. Customer without phone number
3. Quotation accepted during delay
4. Task completed before deadline
5. Employee unavailable
6. Manager missing

Users should be able to save and rerun these cases when editing a workflow. A workflow author should immediately know whether a modification breaks previously expected behaviour.

### 6.3 Execution history

Existing execution history shows:

- Run ID.
- CRM record reference.
- Version.
- Execution status.
- Step trace.
- Error reason.
- Retry for selected states.

However, the execution engine currently truncates individual input and output snapshots to approximately 800 characters. This can produce incomplete JSON and prevent meaningful inspection.

#### Recommended execution detail view

```text
Execution #10482
Workflow: Quotation follow-up
Version: 7
Triggered by: Quotation sent
CRM record: QT-1042

Started: 10:00:04
Finished: 10:00:09
Duration: 5.2 seconds

✓ Quotation received
✓ Customer found
✓ Employee resolved
✓ Task created
✗ Notification failed
– Escalation waiting
```

Clicking any step should allow inspection of:

- Input.
- Output.
- Resolved expressions.
- Matching conditions.
- Selected branch.
- Record IDs.
- Action receipts.
- Execution duration.
- Error details.
- Retry attempts.

The original workflow version should be rendered on the canvas with execution status highlighted.

### 6.4 Retry and failure management

Currently, held runs can resume from their failed node. That is useful, but incomplete. We need a proper execution recovery centre.

| Failure type | Expected behaviour |
|---|---|
| Temporary database failure | Controlled automatic retry |
| Invalid expression | Hold and identify the invalid field |
| Missing employee | Assignment exception |
| Missing CRM record | Explicit stopped outcome |
| Unconfirmed notification | Reconcile delivery |
| Failed loop item | Retry that item |
| Invalid workflow configuration | Prevent publication |
| Interrupted execution | Recover from durable checkpoint |
| Exhausted retries | Management review |

We also need:

- Configurable retry count.
- Retry interval.
- Exponential backoff.
- Error branches.
- Failed execution queue.
- Review and resolve uncertain actions.
- Replay using original inputs in simulation.
- Distinct handling of technical failures and business-rule rejections.

Make's incomplete executions and n8n's debugging functionality are good references here.

---

## 7. Phase 3 — Task tracker and SLA platform

**This is the largest unfinished area.**

The historical Founder OS operations documents describe a considerably richer task accountability system than we currently have. The earlier plan explicitly identified:

- Two independent SLA clocks.
- Business calendars.
- Organizational escalation.
- Reassignment accountability.
- SLA transition history.
- Stateful management intervention.
- Existing task-board integration.

These requirements remain incomplete. See _Operations Platform Plan — Sections 8–10_.

### 7.1 Current SLA implementation

We have a working SLA node that supports:

- Existing task due dates.
- Minutes from task creation.
- Reminder before deadline.
- Breach notification.
- Escalation after deadline.
- Explicit escalation recipient.
- Editable message templates.
- Persistent waiting state.
- Deadline adjustments.
- Cancellation for closed tasks.
- Duplicate-delivery reservations.

This is a useful starting point. But essentially, it is currently **one deadline and three notification stages**.

### 7.2 Missing independent SLA clocks

Your earlier specification explicitly required two clocks.

| SLA | Starts | Ends |
|---|---|---|
| Acknowledgement SLA | Task assigned | Employee acknowledges |
| Completion SLA | Task becomes actionable | Task completed or resolved |

Consider a procurement task assigned at 10 AM.

- Acknowledgement deadline: 10:15 AM
- Completion deadline: 2:00 PM

The employee acknowledges at 10:10 AM. The system should record:

- Acknowledgement SLA: **Met**
- Completion SLA: **Running**

If the task remains unfinished at 2 PM:

- Acknowledgement SLA: **Met**
- Completion SLA: **Breached**

Currently, the SLA node does not model those independent obligations.

#### Additional recommended clock types

- Assignment SLA for unclaimed work.
- First-response SLA.
- Completion SLA.
- Approval SLA.
- Intervention SLA.
- No-progress timer.

These should reuse one configurable clock engine.

### 7.3 Business calendar awareness

The current SLA implementation primarily adds minutes to a timestamp or reads `dueAt`. The existing Wait node's business-day calculation uses Monday to Friday.

Your actual CRM has:

- HR shifts.
- Holidays.
- Employee leave.
- Department schedules.
- Company operating hours.
- IST scheduling.
- Different operational calendars.

Interestingly, the existing sourcing simulation already implements parts of this logic (reference: `ops/pilot/policy.ts`). We should generalize and reuse that proven calculation logic.

#### Examples

| Scenario | Expected result |
|---|---|
| Four working-hour SLA assigned at 5 PM | Continue on the next working day |
| Employee on approved leave | Follow configured availability policy |
| Department holiday | Exclude non-working time |
| Task blocked awaiting customer | Pause only if policy allows |
| Employee reassigned | Recalculate future obligations according to policy |
| Continuous emergency SLA | Count all elapsed time |

These policies need to be configurable rather than hardcoded.

### 7.4 Escalation is currently a notification

Your earlier specification makes an important distinction:

> The SLA engine detects that a deadline has been missed. The escalation engine decides who must intervene.

Currently, the escalation stage sends an in-app notification to a selected employee. It does not create and maintain a management intervention responsibility.

#### Required escalation lifecycle

An escalation should have:

- Original task.
- Original assignee.
- Breach reason.
- Responsible manager.
- Escalation level.
- Intervention deadline.
- Corrective action.
- Reassignment history.
- Resolution note.
- Resolution timestamp.
- Historical record.

**Reading a notification should never automatically resolve an escalation.**

### 7.5 Dynamic recipient resolution

Currently, most actions require selecting a specific employee. This creates maintenance problems whenever employees or reporting lines change. We should support dynamic recipient strategies.

| Recipient | Resolution |
|---|---|
| Event actor | Employee who performed the action |
| Record owner | Owner of the relevant CRM record |
| Task assignee | Current assigned employee |
| Reporting manager | Employee's reporting relationship |
| Department head | Department hierarchy |
| Department role | Employees holding a designated role |
| Salesperson | Linked sales employee |
| Regional manager | Relevant region's management |
| Management | Configured management recipients |
| Explicit employee | Manually selected employee |

This should reuse the existing organizational structure and employee-to-login mappings. A missing recipient should create an actionable assignment exception.

### 7.6 Task lifecycle integration

The CRM already contains a task engine based on `core_action`. It supports lifecycle transitions and different permission-aware work queues. We should build on it.

#### Required workflow integration

```text
Task opened
    ↓
Acknowledged
    ↓
In progress
    ↓
Blocked / Reassigned
    ↓
Completed / Cancelled
    ↓
Reopened if necessary
```

Every relevant transition should:

- Produce a workflow event.
- Update the appropriate SLA clocks.
- Preserve the original responsibility.
- Record the actor and reason.
- Recalculate applicable future deadlines.
- Close or update pending escalations.
- Avoid duplicate tasks.

Currently, the default SLA starter listens for newly created tasks with an existing due date. This leaves important cases requiring explicit handling:

- Tasks assigned a due date later.
- Reopened tasks.
- Previously existing open tasks.
- Tasks that change ownership.
- Tasks created without a deadline.
- Separate acknowledgement and completion deadlines.

### 7.7 Ready-made SLA templates

Your original request specifically asked for templates so non-technical users could easily configure SLAs. Currently, there is one dedicated SLA starter: **Task SLA · remind and escalate**. That does not fully satisfy the requirement.

#### Recommended template library

| Template | Purpose |
|---|---|
| Basic task deadline | Reminder, breach and escalation |
| Acknowledgement SLA | Ensure responsibility is accepted |
| Completion SLA | Ensure work is finished |
| High-priority task | Faster management intervention |
| Quotation follow-up | Ensure salesperson follows up |
| Procurement sourcing | Ensure rate collection |
| Customer response | Ensure timely response |
| Dispatch commitment | Monitor committed dispatch dates |
| Approval pending | Escalate unanswered approvals |
| Overdue payment follow-up | Create collection responsibilities |
| Inactive task | Detect lack of progress |
| Department queue | Escalate unclaimed work |
| Daily overdue digest | Consolidate pending responsibilities |

Each template should include:

- Plain-language description.
- Configurable timings.
- Default recipient strategy.
- Editable messages.
- Calendar selection.
- Completion conditions.
- Escalation levels.
- Test scenarios.
- Preview of resulting deadlines.

The actual business timings should be approved by you rather than assumed by the implementation.

---

## 8. Timers, reliability and duplicate prevention

This area needs dedicated engineering before operational rollout.

### 8.1 What already works

The current implementation persists:

- Waiting executions.
- Workflow versions.
- Scheduled due times.
- Loop state.
- Referenced node outputs.
- Delivery reservations.

That is a good foundation for restart recovery.

### 8.2 Execution capacity is currently too limited

I found the following execution limits:

| Operation | Current limit |
|---|---|
| Waiting executions advanced per minute | 5 |
| Event candidates per active workflow per tick | 40 |
| Steps before checkpoint | 50 |
| General search candidates | 100 |
| Search result limit | 50 |
| Merge records | 100 |
| Simulation steps | 500 |
| Workflow nodes | 80 |
| Workflow connections | 140 |

Some limits are reasonable safeguards. **The five-executions-per-minute limit is a serious bottleneck** for a platform expected to support hundreds of workflows.

For example, if 500 independent SLA reminders become due simultaneously, processing five per minute would require approximately 100 minutes, even assuming each requires only one advancement and nothing else is competing.

Reference: `runner.ts`

#### Required improvements

- Prioritize overdue SLA deadlines.
- Separate execution capacity for time-sensitive work.
- Fair distribution between workflows.
- Bounded parallel processing.
- Durable leases.
- Restart recovery.
- Checkpointed execution.
- Backlog monitoring.
- Execution latency metrics.
- Late-timer reporting.
- Load testing against realistic CRM volumes.

We should use the existing Cloudflare/D1 architecture and evaluate existing queue infrastructure for distributing execution work.

### 8.3 Duplicate prevention remains incomplete

The current SLA implementation reserves a delivery key based on:

```text
Task + Deadline + Stage + Recipient
```

This prevents a repeated submission through that path. However, there is a gap between:

1. Reserving a notification.
2. Creating the notification.
3. Marking the reservation as sent.

If execution is interrupted between those operations, the system can be left with an unconfirmed reservation. The implementation deliberately avoids automatically resending it, which protects against duplicates but can leave a notification undelivered. The recovery interface for handling these cases is incomplete.

There are also separate notification paths for task assignment, task completion, default overdue digests and workflow notifications.

#### Required solution

- One stable business identity for each intended delivery.
- Atomic creation where supported by the in-app notification writer.
- Durable notification receipts.
- Detection of interrupted submissions.
- Automatic reconciliation where the outcome is provable.
- Manual review for genuinely ambiguous outcomes.
- Duplicate prevention across overlapping legacy and workflow policies.
- An operator-facing delivery exceptions queue.

The existing core notification writer is protected by the repository's core lock. Any required change to that writer needs the existing core-change review process.

#### Acceptance test

We deliberately interrupt execution:

- Before reservation.
- After reservation.
- During notification creation.
- After creation but before confirmation.
- During retry.
- During concurrent execution.

For in-app notifications, the result should be one intended notification with a traceable outcome.

---

## 9. Replacing the Ops Console — the largest migration gap

### 9.1 What was actually implemented

Currently, the Workflow Automation workspace contains:

- Workflows
- Task SLAs
- Upcoming
- Executions
- Event rules
- Ops migration
- Analytics

However, the Event rules tab renders the existing Ops Console component. The original Ops Console is also still present in navigation.

Relevant files: `WorkflowDashboard.tsx`, `OpsConsole.tsx`, `nav.tsx`

**We have consolidated access to the existing console, but haven't replaced its underlying rule-management system.**

### 9.2 Imported rules are not full workflows

The current migration logic imports:

- Event type.
- Priority.
- Conditions.
- Ordered actions.
- Recipient configuration.
- Message templates.

However, these are stored as a separate event-route representation in `hlp_workflow_ops`. The delivery logic still relies on the legacy Ops rule matching.

This means an existing Ops rule cannot yet be freely transformed into a full visual workflow containing arbitrary supported conditions, delays, SLA clocks, branches and subsequent CRM actions.

Reference: `workflows/ops.ts`

#### What the migration should produce

An existing rule:

> When rates arrive, notify the salesperson and assign a quotation task.

Should become an editable workflow:

> _[Workflow diagram not included in the source text]_

The user should be able to open, edit, test, version and publish it using the same workflow editor. We should retain one underlying event dispatcher and one delivery path.

### 9.3 Existing SLA and notification inventory

From the codebase, I identified the following inventory.

| Existing responsibility | Current migration coverage |
|---|---|
| Configured Ops event rules | 🟡 Shadow import available |
| Daily overdue task digest | 🟡 Template migration available |
| Inbound response SLA | 🟡 Alert-template migration available |
| Estimate follow-up creation | 🔴 Separate projector |
| Estimate follow-up reassignment | 🔴 Separate notification logic |
| New task assignment notification | 🔴 Embedded in task creation |
| Task completed by someone else | 🔴 Separate route logic |
| Quotation escalation notification | 🔴 Separate domain logic |
| Procurement SLA simulation | ⚪ Simulation only |
| Unclassified event queue | 🟡 Embedded console |
| Assignment exceptions | 🟡 Existing console capability |
| HR task responsibilities | 🔴 Separate domain |
| Accounts recurring responsibilities | 🔴 Separate domain |
| Debtors reminder automation | ⚪ Separate dry-run process |

This is a source-code inventory. The actual configured production rule list still requires an authorized operational inventory.

Some of these responsibilities should eventually become workflow-managed. Others may remain native CRM behaviour with workflow-visible events. We should explicitly decide that during migration.

### 9.4 A timing discrepancy that needs attention

The existing daily overdue sweep considers deadlines earlier than the start of tomorrow in IST. That means a task with an escalation time of 5 PM today may qualify for the daily digest before 5 PM.

This may be appropriate for a due-today digest, but it is not equivalent to a precise deadline breach. We must distinguish:

- Due today.
- Due soon.
- Currently overdue.
- SLA breached.
- Escalation pending.
- Daily overdue summary.

The existing digest and new SLA clock should have clearly defined, separate responsibilities.

### 9.5 Parallel migration requires stronger evidence

The previous implementation includes a seven-day comparison gate. That is a good decision. However, its current comparison primarily evaluates the proposed action plans against the existing action plans.

We should extend this to compare actual business outcomes and detect missing observations.

| Comparison | Required |
|---|---|
| Event received | Yes |
| Matching rule selected | Yes |
| Business condition evaluated | Yes |
| Employee resolved | Yes |
| Task created or reused | Yes |
| Deadline calculated | Yes |
| Reminder schedule | Yes |
| Breach schedule | Yes |
| Escalation recipient | Yes |
| Rendered notification | Yes |
| Duplicate suppression | Yes |
| Cancellation behaviour | Yes |
| Failure behaviour | Yes |

We also need a policy for rare or weekly events which cannot naturally produce matching hits on every day of the comparison period. The existing seven-day requirement should remain in force until an alternative evidence policy is explicitly approved.

#### Correct migration lifecycle

```text
Discovered
    ↓
Inventoried
    ↓
Converted into workflow
    ↓
Validated against historical examples
    ↓
Shadow execution
    ↓
Comparison reviewed
    ↓
Eligible for cutover
    ↓
Workflow delivery enabled
    ↓
Monitored
    ↓
Legacy rule retired
```

During shadow execution, both decision engines calculate the outcome, but only one submits real actions.

**No production rules have been switched so far.**

---

## 10. Phase 4 — Organization and delegation

### 10.1 What is currently implemented

| Capability | Status |
|---|---|
| Dedicated workflow workspace | ✅ |
| Labels | ✅ |
| Folder assignment | ✅ Basic |
| Search | ✅ |
| Status filters | ✅ |
| Owner assignment | ✅ |
| Role-based View | ✅ |
| Role-based Edit | ✅ |
| Role-based Publish | ✅ |
| Role-based Run | ✅ |
| Separate SLA list | 🟡 Basic |
| Access revocation | ✅ Tested |
| Hundreds of workflows | 🟡 Not fully validated |

### 10.2 Folder management

Currently, a folder is primarily a text field. We need a proper organizational experience.

```text
Workflow Automation
│
├── All workflows
├── My workflows
├── Shared with me
├── Recently edited
├── Requires attention
├── Archived
│
├── Departments
│   ├── Sales
│   ├── Procurement
│   ├── Accounts
│   ├── Dispatch
│   ├── HR
│   └── Management
│
└── SLA Policies
    ├── Acknowledgement
    ├── Completion
    ├── Escalation
    └── Notification policies
```

#### Additional management features

- Folder creation and renaming.
- Folder selection rather than exact text entry.
- Bulk move.
- Bulk label assignment.
- Bulk pause.
- Duplicate entire workflow.
- Archive and restore.
- Favourite workflows.
- Saved search filters.
- Filter by trigger type.
- Filter by last execution.
- Filter by failure state.
- Filter by department.
- Identify workflows using a particular employee.
- Identify workflows referencing another workflow.

### 10.3 SLA separation needs to be structural

Currently, the SLA workflow list is determined by checking whether the saved draft contains an SLA node. This can create inconsistencies. For example:

- A published SLA workflow has an SLA node.
- An author removes that node from an unpublished draft.
- The workflow can move out of the SLA list even though its published behaviour still contains the SLA.

We should introduce explicit workflow classification:

- General automation
- Task automation
- SLA policy
- Escalation policy
- Notification policy
- Event resolution
- Reusable sub-workflow

The workflow's identity should remain stable even while its draft changes.

### 10.4 Permissions need deeper CRM scoping

The four requested workflow permissions exist. However, workflow authorization and CRM data authorization are different things.

A Sales employee may have permission to run a workflow, but that should not automatically give them permission to operate on every sales record in the company.

The current access model restricts connector changes, direct CRM preview and certain cross-source operations. However, the inspected manual execution and history paths require additional record-level scope enforcement.

#### Required permission layers

| Permission | Determines |
|---|---|
| Workflow View | Can see workflow definition |
| Workflow Edit | Can change draft |
| Workflow Publish | Can activate a version |
| Workflow Run | Can initiate authorized executions |
| Execution View | Can inspect appropriate execution information |
| Data access | Which CRM records and fields are accessible |
| Action authority | Which mutations can be performed |
| Access management | Who can delegate workflow rights |

The existing CRM authorization system should remain the source of truth.

Additionally, the workflow owner and approval authority need clearer semantics: the current approval node is called _Owner approval_, while the approval operation remains root-only.

---

## 11. Versioning and publishing

We already have a good foundation:

- Draft storage.
- Published versions.
- Version-pinned running executions.
- Restore previous definitions.
- Optimistic revision checks.
- Pause and resume.

### Missing capabilities

- Draft autosave and recovery.
- Version descriptions.
- Published-by details.
- Publication history.
- Visual comparison between versions.
- Changed-node highlighting.
- Validation report before publishing.
- Dependency checks.
- Conflicting workflow detection.
- Impact assessment.
- One-click rollback through a reviewed version.
- Explicit handling of pending executions during rollback.

### Recommended publication screen

```text
Publish version 8

Changes since version 7
──────────────────────────────
+ Added escalation step
~ Changed reminder from 30 to 15 minutes
~ Changed manager recipient
- Removed additional notification

Validation
──────────────────────────────
✓ All nodes connected
✓ Expressions valid
✓ Recipients resolved
✓ CRM permissions valid
✓ Test cases passed
✓ No duplicate delivery conflicts

Existing active executions: 43
These will continue using version 7.
```

This would make publication much safer for non-technical workflow owners.

---

## 12. Analytics and monitoring

Our current analytics primarily focuses on executions, messaging delivery and linked conversions. The analytics query also has a 100-workflow selection limit (reference: `analytics.ts`).

We need operational analytics designed specifically for Founder OS.

### Workflow analytics

- Total executions.
- Successful executions.
- Failed executions.
- Held executions.
- Waiting executions.
- Average execution time.
- Most frequently failing nodes.
- Retry success rate.
- Execution backlog.
- Last successful execution.

### SLA analytics

- Active SLAs.
- Due soon.
- Breached.
- Acknowledgement compliance.
- Completion compliance.
- Average acknowledgement time.
- Average completion time.
- Open escalations.
- Repeated breaches.
- Department-wise compliance.
- Employee-wise compliance.
- Manager intervention time.

### Event coverage analytics

- Business events observed.
- Events resolved by workflows.
- Events explicitly ignored.
- Unclassified events.
- Events awaiting assignment.
- Resolution coverage percentage.
- Rules producing no matches.
- Conflicting rules.

This ties back directly to your original operations infrastructure proposal.

---

## 13. The architecture I recommend

We should **extend the current implementation rather than rewrite it**.

| Existing infrastructure to reuse | Responsibility |
|---|---|
| React Flow | Visual editor |
| Workflow interpreter | Workflow execution |
| `core_log` | Canonical business-event and audit ledger |
| `core_action` | Task master |
| `core_action_event` | Task lifecycle |
| Existing notification writer | In-app notification creation |
| EventHub | Live updates |
| D1 | Durable state |
| Existing cron | Scheduled execution |
| HR organization chart | Dynamic recipient resolution |
| HR calendar and shifts | SLA calculations |
| Existing access system | Permissions and scope |
| Ops rule engine | Event matching during migration |
| Existing CRM services | Authorized business mutations |

No third-party integration expansion is necessary.

---

## 14. Revised implementation roadmap

I recommend completing the original four phases through the following smaller, demonstrable milestones.

### Milestone 1 — Editor and expression correctness

**Priority: Critical**

- Finish expression validation.
- Standardize node output contracts.
- Resolve preview and execution discrepancies.
- Return actual CRM action IDs.
- Detect deleted or invalid references.
- Improve mapping for arrays and upstream outputs.
- Add draft recovery.
- Verify keyboard behaviour in browsers.

> **Demo:** Map a real quotation through customer lookup, employee lookup, task creation and notification, then verify every resulting value.

### Milestone 2 — Execution and data engine

**Priority: Critical**

- Introduce structured item relationships.
- Improve CRM searches.
- Remove silent candidate truncation.
- Implement router and switch.
- Implement independent branch execution.
- Implement durable merge behaviour.
- Improve nested loops.
- Add aggregation and grouping.
- Preserve typed values.

> **Demo:** Process multiple quotations belonging to multiple customers and create correctly linked responsibilities for each salesperson.

### Milestone 3 — Testing, debugging and reliability

**Priority: Critical**

- Three-pane node inspection.
- Pinned data.
- Saved test cases.
- Isolated action execution.
- Detailed execution history.
- Canvas-based execution debugging.
- Failure recovery.
- Retry policies.
- Delivery reconciliation.
- Scheduler capacity improvements.
- Restart and concurrency testing.

> **Demo:** Interrupt an execution halfway through, restart the runner and prove that completed actions are not repeated.

### Milestone 4 — CRM-native business automation

**Priority: High**

- Business-event registry.
- CRM action registry.
- Dynamic employee resolution.
- Task lifecycle nodes.
- Approval and intervention nodes.
- CRM domain-specific actions.
- Record-level access enforcement.

> **Demo:** A rates-received event automatically identifies the salesperson, creates the quotation responsibility and monitors its progress.

### Milestone 5 — Complete SLA and escalation engine

**Priority: Critical**

- Acknowledgement SLA.
- Completion SLA.
- Business calendars.
- Multiple reminder levels.
- Dynamic manager escalation.
- Stateful intervention records.
- Task reassignment handling.
- Pause and resume.
- Reopening behaviour.
- SLA templates.
- SLA analytics.

> **Demo:** A task assigned near closing time crosses into the next working day, is acknowledged, subsequently breaches its completion deadline and escalates through the real reporting hierarchy.

### Milestone 6 — Replace Ops Console

**Priority: Critical**

- Inventory every relevant rule and notification producer.
- Convert eligible existing rules into editable workflows.
- Preserve rule precedence.
- Preserve existing coverage decisions.
- Support historical comparison.
- Run real shadow comparisons.
- Detect discrepancies.
- Switch eligible routes individually.
- Verify rollback.
- Retire redundant legacy administration after confirmed parity.

> **Demo:** Convert an existing Ops rule into a visual workflow and show matching outcomes without sending duplicate notifications.

### Milestone 7 — Organization and delegation

**Priority: High**

- Proper folder management.
- Workflow classification.
- Bulk operations.
- Workflow ownership management.
- Department-aware permissions.
- Execution-data visibility.
- Workflow dependency tracking.
- Version comparison.
- Archiving.
- Scalable search and filtering.

> **Demo:** A department manager creates or edits an authorized workflow, a separate publisher activates it and an operator executes it within their permitted CRM scope.

### Milestone 8 — Operational dashboard and final acceptance

**Priority: High**

- Workflow health.
- SLA compliance.
- Escalation monitoring.
- Execution backlog.
- Delivery exceptions.
- Business-event coverage.
- Failure analysis.
- Performance testing.
- Existing workflow compatibility verification.
- End-to-end acceptance demonstrations.

> **Demo:** From one workspace, you can determine which workflows are running, what failed, which responsibilities are overdue and who must intervene.

---

## 15. What I would prioritize immediately

If we start the next implementation cycle, I would prioritize these ten items in order.

| Rank | Improvement | Reason |
|---|---|---|
| 1 | Preview and execution consistency | Fundamental trust |
| 2 | Structured node outputs | Enables chained automation |
| 3 | Complete CRM record searches | Prevents incorrect business decisions |
| 4 | Durable execution recovery | Prevents lost work |
| 5 | Scheduler scalability | Makes deadlines meaningful |
| 6 | Duplicate-safe notification delivery | Prevents repeated or missing alerts |
| 7 | Business-event triggers and CRM actions | Makes the platform CRM-native |
| 8 | Complete SLA and escalation engine | Enables accountability |
| 9 | Full Ops workflow conversion | Eliminates fragmented administration |
| 10 | Execution debugging and management | Makes the platform independently usable |

I would prioritize these ahead of cosmetic canvas improvements.

---

## 16. Decisions I need from you before implementation

Your original working rules specifically require asking when a requirement is unclear. There are four important architectural decisions remaining.

### Decision 1 — How universal should the platform be?

**My recommendation:** Eventually cover all relevant CRM departments through one workflow engine, beginning with Sales, Procurement, CRM Tasks, Dispatch and Notifications. Include HR and Accounts through their existing domain services in subsequent milestones.

### Decision 2 — How advanced should the expression engine become?

**My recommendation:** Use a safe, powerful expression language with CRM-aware functions, conditional values, arrays, dates, calculations and employee resolution. Keep arbitrary executable code outside the workflow builder.

### Decision 3 — What should happen to the Ops Console?

**My recommendation:** Fully replace its rule-authoring interface after successful migration. Preserve its useful capabilities — unclassified events, coverage, open tasks, sourcing preview and exceptions — as native sections inside Workflow Automation. Keep the legacy dispatch path available throughout the comparison and rollback period.

### Decision 4 — Should the earlier SLA infrastructure vision be included?

**My recommendation:** Yes. Include independent acknowledgement and completion clocks, business calendars, organizational escalation, intervention tracking and reassignment accountability. That is what transforms ordinary reminder automation into an actual Founder OS accountability system.

---

## Final assessment

We have a good foundation and should continue building on it.

The previous implementation delivered a meaningful first version, but the earlier conclusion that all four phases were complete was premature.

Your original goal should ultimately enable you to say:

> Whenever a particular business event happens in my company, I can visually define what happens next, who becomes responsible, how much time they have, what happens when they fail, and how I verify that the entire process worked.

That is the product we should finish building.

I recommend adopting the eight milestones above as the remaining implementation roadmap, with one verified demonstration and approval checkpoint after every milestone.

I have completed this research and gap analysis in Plan mode. No repository files were changed. Once you approve the revised scope, switch to _[text cut off in the source]_

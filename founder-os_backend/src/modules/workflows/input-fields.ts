// Canonical inventory of configurable workflow node fields.
// The visual editor uses this to choose Fixed/Variable controls and validation
// types; the runtime remains compatible with existing workflow JSON.

export type InputMode = 'fixed' | 'variable';
export type FieldCapability = 'fixed' | 'mixed' | 'typed' | 'reference' | 'restricted';
export type FieldKind = 'text' | 'multiline' | 'integer' | 'number' | 'boolean' | 'time' | 'select' | 'reference' | 'conditions' | 'rows' | 'employee';
export type FieldControl = 'text' | 'textarea' | 'number' | 'checkbox' | 'time' | 'select' | 'reference' | 'conditions' | 'rows' | 'employee';

export interface WorkflowFieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  capability: FieldCapability;
  modes: InputMode[];
  control: FieldControl;
  options?: string[];
  required?: boolean;
  secret?: boolean;
}

const MODES: Record<FieldCapability, InputMode[]> = {
  fixed: ['fixed'],
  mixed: ['fixed', 'variable'],
  typed: ['fixed', 'variable'],
  reference: ['fixed', 'variable'],
  restricted: ['fixed'],
};
const CONTROL: Record<FieldKind, FieldControl> = {
  text: 'text', multiline: 'textarea', integer: 'number', number: 'number', boolean: 'checkbox',
  time: 'time', select: 'select', reference: 'reference', conditions: 'conditions', rows: 'rows', employee: 'employee',
};

function f(key: string, label: string, kind: FieldKind = 'text', capability: FieldCapability = 'fixed', extra: Partial<WorkflowFieldSpec> = {}): WorkflowFieldSpec {
  return { key, label, kind, capability, modes: MODES[capability], control: CONTROL[kind], ...extra };
}
const mixed = (key: string, label: string, kind: FieldKind = 'text', extra: Partial<WorkflowFieldSpec> = {}) => f(key, label, kind, 'mixed', extra);
const typed = (key: string, label: string, kind: FieldKind = 'number', extra: Partial<WorkflowFieldSpec> = {}) => f(key, label, kind, 'typed', extra);
const ref = (key: string, label: string, extra: Partial<WorkflowFieldSpec> = {}) => f(key, label, 'reference', 'reference', extra);

const label = f('label', 'Node name', 'text', 'fixed');
const generic = [
  typed('expires', 'Expiry minutes', 'integer'),
  typed('retries', 'Retry attempts', 'integer'),
  typed('retryMinutes', 'Retry delay (minutes)', 'integer'),
];
const disabled = f('disabled', 'Disabled', 'boolean', 'fixed');
const recipients = [
  f('recipient', 'Recipient strategy', 'select', 'fixed', { options: ['explicit', 'field', 'assignee', 'actor', 'salesperson', 'manager', 'head', 'owner', 'recordOwner', 'taskAssignee', 'department', 'departmentHead', 'role', 'team', 'region', 'management'] }),
  f('employee', 'Employee', 'employee', 'fixed'),
  mixed('employeePath', 'Employee ID expression'),
  f('department', 'Department or team', 'reference', 'reference'),
  f('role', 'Role key', 'text', 'fixed'),
];
const conditions = [
  f('rules', 'Conditions', 'conditions', 'typed'),
  f('join', 'Condition logic', 'select', 'fixed', { options: ['all', 'any'] }),
];
const notes = [f('note', 'Sticky note', 'multiline', 'fixed')];

export const FIELD_CATALOG: Record<string, WorkflowFieldSpec[]> = {
  trigger: [
    label, ...generic,
    f('source', 'CRM source', 'select', 'restricted'),
    f('mode', 'Start when', 'select', 'fixed', { options: ['created', 'updated', 'changed', 'schedule', 'manual', 'business', 'handover', 'webhook', 'form', 'called', 'custom'] }),
    f('eventType', 'Business event', 'select', 'fixed'),
    f('field', 'Changed field', 'reference', 'fixed'),
    f('includeCreated', 'Include newly created records', 'boolean', 'fixed'),
    f('accepts', 'Fields to ask for', 'rows', 'fixed'),
    f('eventName', 'Custom event name'),
    f('signed', 'Require a signature', 'boolean'),
    f('eventPath', 'Path to the event ID'),
    f('formTitle', 'Form title'),
    f('formText', 'Form description', 'multiline'),
    f('formButton', 'Button text'),
    f('formDone', 'Message after sending', 'multiline'),
    typed('times', 'Time slots (IST)', 'text'),
    typed('days', 'Weekdays', 'text'),
    f('once', 'Only once per record', 'boolean', 'fixed'),
    f('stopReply', 'Stop on customer reply', 'boolean', 'fixed'),
    f('onlyDue', 'Stop when overdue balance clears', 'boolean', 'fixed'),
    typed('cap', 'Recipient daily limit', 'integer'),
    ...conditions,
  ],
  condition: [label, ...generic, disabled, ...conditions],
  filter: [label, ...generic, disabled, ref('items', 'Array field', { required: true }), ...conditions],
  router: [label, ...generic, disabled, ...conditions],
  switch: [label, ...generic, disabled, ...conditions],
  aggregate: [
    label, ...generic, disabled, ref('items', 'Array field', { required: true }),
    f('field', 'Group by field', 'reference', 'reference'),
    f('groupFields', 'Additional grouping fields', 'rows', 'reference'),
    f('amountField', 'Sum field', 'reference', 'reference'),
    f('uniqueField', 'Unique field', 'reference', 'reference'),
    typed('limit', 'Maximum rows', 'integer'),
  ],
  transition: [
    label, ...generic, disabled,
    mixed('taskId', 'Task ID expression'),
    f('to', 'New status', 'select', 'fixed', { options: ['ACKNOWLEDGED', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED', 'OPEN'], required: true }),
    mixed('body', 'Transition note'),
  ],
  merge: [
    label, ...generic, disabled,
    f('mode', 'Merge strategy', 'select', 'fixed', { options: ['branch', 'append', 'match', 'position', 'combine'] }),
    f('duplicate', 'Duplicate handling', 'select', 'fixed', { options: ['all', 'first', 'drop', 'right', 'keep', 'rename'] }),
    ref('left', 'Left records'),
    ref('right', 'Right records'),
    f('field', 'Left match/group field', 'reference', 'reference'),
    f('rightField', 'Right match field', 'reference', 'reference'),
    f('fields', 'Combined fields', 'rows', 'reference'),
    typed('limit', 'Maximum merged rows', 'integer'),
  ],
  sla: [
    label, ...generic, disabled,
    f('clock', 'SLA calendar', 'select', 'fixed', { options: ['continuous', 'company', 'shift'] }),
    f('open', 'Opens at', 'time', 'fixed'),
    f('close', 'Closes at', 'time', 'fixed'),
    typed('minutes', 'Completion minutes from creation', 'integer'),
    typed('before', 'Reminder minutes before', 'integer'),
    typed('after', 'Escalation minutes after', 'integer'),
    typed('ackMinutes', 'Acknowledgement minutes', 'integer'),
    ...recipients,
    typed('headAfter', 'Head escalation minutes after', 'integer'),
    f('pauseBlocked', 'Pause while task is blocked', 'boolean', 'fixed'),
    f('resetAssignment', 'Restart clock on reassignment', 'boolean', 'fixed'),
    f('reopen', 'Restart clock when reopened', 'boolean', 'fixed'),
    mixed('reminder', 'Reminder template', 'text'),
    mixed('breach', 'Breach template', 'text'),
    mixed('escalation', 'Escalation template', 'text'),
    mixed('ackBody', 'Acknowledgement template', 'text'),
    mixed('head', 'Head escalation template', 'text'),
  ],
  wait: [
    label, ...generic, disabled,
    typed('amount', 'Wait for', 'integer', { required: true }),
    f('unit', 'Duration unit', 'select', 'fixed', { options: ['minutes', 'hours', 'days', 'business days'] }),
    f('anchor', 'From date field', 'reference', 'reference'),
    f('time', 'At time (IST)', 'time', 'fixed'),
  ],
  wait_event: [
    label, ...generic, disabled, ...conditions,
    typed('timeout', 'Timeout', 'integer'),
    f('timeoutUnit', 'Timeout unit', 'select', 'fixed', { options: ['minutes', 'hours', 'days'] }),
  ],
  approval: [label, ...generic, disabled, mixed('body', 'Approval message', 'multiline', { required: true })],
  foreach: [
    label, ...generic, disabled,
    ref('items', 'Array field', { required: true }),
    typed('batchSize', 'Batch size', 'integer'),
    typed('maxItems', 'Item limit', 'integer'),
    f('errorPolicy', 'When an item fails', 'select', 'fixed', { options: ['stop', 'continue'] }),
    f('skipRules', 'Skip conditions', 'conditions', 'typed'),
    f('skipJoin', 'Skip condition logic', 'select', 'fixed', { options: ['all', 'any'] }),
    f('collect', 'Collect output path', 'reference', 'reference'),
  ],
  run_workflow: [
    label, ...generic, disabled,
    f('workflowId', 'Sub-workflow', 'select', 'restricted', { required: true }),
    typed('revision', 'Published version', 'integer', { required: true }),
    mixed('inputs', 'Sub-workflow inputs', 'rows'),
  ],
  send_event: [label, ...generic, disabled, f('eventName', 'Event name', 'text', 'fixed', { required: true }), mixed('inputs', 'Event values', 'rows')],
  stop: [label, ...generic, disabled],
  set_output: [label, ...generic, disabled, mixed('outputs', 'Output values', 'rows')],
  search: [
    label, ...generic, disabled,
    f('source', 'CRM source', 'select', 'restricted', { required: true }),
    ...conditions,
    typed('limit', 'Result limit', 'integer'),
    f('sort', 'Order', 'select', 'fixed', { options: ['newest', 'oldest'] }),
    f('filters', 'Search filters', 'conditions', 'fixed'),
  ],
  ai: [
    label, ...generic, disabled,
    f('operation', 'Operation', 'select', 'fixed', { options: ['classify', 'extract', 'summarize', 'decide', 'draft'] }),
    mixed('prompt', 'Prompt', 'multiline', { required: true }),
    f('labels', 'Allowed labels', 'text', 'fixed'),
    f('outputFields', 'Output fields', 'text', 'fixed'),
  ],
  update: [
    label, ...generic, disabled,
    f('target', 'Target', 'select', 'restricted', { required: true }),
    mixed('fields', 'Fields to fill', 'rows'),
  ],
  note: [label, ...generic, disabled, ...notes],
  email: [
    label, ...generic, disabled, ...recipients,
    mixed('subject', 'Subject', 'text', { required: true }),
    ref('toField', 'Recipient email field'),
    mixed('body', 'Email body', 'multiline', { required: true }),
    f('templateId', 'Approved template', 'select', 'restricted'),
    f('mapping', 'Template variables', 'reference', 'reference'),
  ],
  task: [
    label, ...generic, disabled, ...recipients,
    typed('hours', 'Due in hours', 'number'),
    mixed('body', 'Task title', 'multiline', { required: true }),
    f('category', 'Task category', 'text', 'fixed'),
    f('priority', 'Priority', 'select', 'fixed', { options: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] }),
  ],
  notify: [
    label, ...generic, disabled, ...recipients,
    mixed('title', 'Notification title'),
    mixed('body', 'Notification text', 'multiline', { required: true }),
  ],
  whatsapp: [
    label, ...generic, disabled, ...recipients,
    f('purpose', 'Consent purpose', 'select', 'fixed', { options: ['quotation', 'followup', 'dispatch', 'payment', 'marketing'] }),
    ref('phoneField', 'Phone field'),
    f('templateId', 'Approved template', 'select', 'restricted'),
    f('mapping', 'Template variables', 'reference', 'reference'),
  ],
  campaign: [
    label, ...generic, disabled, ...recipients,
    f('purpose', 'Consent purpose', 'select', 'fixed', { options: ['marketing'] }),
    ref('phoneField', 'Phone field'),
    f('templateId', 'Approved template', 'select', 'restricted'),
    f('mapping', 'Template variables', 'reference', 'reference'),
  ],
};

export function fieldCatalog(): Record<string, WorkflowFieldSpec[]> {
  return FIELD_CATALOG;
}

export function fieldCapability(kind: string, key: string): WorkflowFieldSpec | undefined {
  return FIELD_CATALOG[kind]?.find((field) => field.key === key);
}

import { AlarmClock, Banknote, Bell, Braces, ClipboardList, Clock3, Database, FileText, GitBranch, Hand, Hourglass, Inbox, ListFilter, Mail, Megaphone, Merge,
  MessageCircle, MousePointer2, Octagon, Package, Pencil, Plus, Radio, RadioTower, Repeat, RefreshCw, Route, Send, Sigma, Sparkles, SquareCheck, StickyNote, Truck,
  UserRound, UserPlus, Webhook, Workflow as WorkflowIcon, Zap, type LucideIcon } from 'lucide-react';
import type { Step } from '@/integrations/workflows';

const art: Record<string, [LucideIcon, string]> = {
  trigger: [Zap, 'text-orange-500'], manual: [MousePointer2, 'text-slate-500'], record: [Radio, 'text-orange-500'], schedule: [Clock3, 'text-emerald-600'], event: [Zap, 'text-orange-500'], webhook: [Webhook, 'text-rose-500'], form: [ClipboardList, 'text-teal-600'], called: [WorkflowIcon, 'text-orange-500'], custom: [RadioTower, 'text-violet-500'], send_event: [Send, 'text-violet-500'],
  condition: [GitBranch, 'text-emerald-600'], switch: [Route, 'text-sky-600'], router: [Route, 'text-violet-500'], filter: [ListFilter, 'text-sky-600'], aggregate: [Sigma, 'text-sky-600'], merge: [Merge, 'text-sky-600'], set_output: [Braces, 'text-sky-600'],
  wait: [Clock3, 'text-amber-500'], wait_event: [Hourglass, 'text-amber-500'], foreach: [Repeat, 'text-teal-600'], run_workflow: [WorkflowIcon, 'text-orange-500'], stop: [Octagon, 'text-slate-500'],
  search: [Database, 'text-teal-600'], update: [Pencil, 'text-teal-600'], transition: [RefreshCw, 'text-teal-600'], task: [SquareCheck, 'text-teal-600'], notify: [Bell, 'text-amber-500'], sla: [AlarmClock, 'text-rose-500'],
  ai: [Sparkles, 'text-violet-500'], approval: [Hand, 'text-amber-500'], note: [StickyNote, 'text-amber-500'], add: [Plus, 'text-slate-500'],
  whatsapp: [MessageCircle, 'text-green-600'], campaign: [Megaphone, 'text-green-600'], email: [Mail, 'text-sky-600'],
  quotation: [FileText, 'text-sky-600'], enquiry: [Inbox, 'text-violet-500'], customer: [UserRound, 'text-teal-600'], lead: [UserPlus, 'text-amber-500'], order: [Package, 'text-orange-500'], dispatch: [Truck, 'text-sky-600'], payments: [Banknote, 'text-emerald-600'],
};
export function glyph(name: string, size = 20) {
  const [Icon, colour] = art[name] || art.trigger;
  return <Icon size={size} strokeWidth={1.75} className={`shrink-0 ${colour}`} aria-hidden />;
}
/** A trigger shows what starts it; every other step shows its own kind. */
export function stepIcon(n: Step) {
  if (n.kind !== 'trigger') return n.kind;
  return ['schedule', 'webhook', 'form', 'called', 'custom'].includes(String(n.mode)) ? String(n.mode) : n.source === 'input' ? 'manual' : n.source === 'inbox' ? 'whatsapp' : n.source === 'work' ? 'task' : n.source || 'trigger';
}

// worker/routes/core-quote-access.ts — shared gates for the quotation domain
// (admin routes + template asset uploads).
import type { Hono } from 'hono';
import { getViewer } from '../viewer';
import type { Bindings } from '../context';
import { requireSalesManager } from './sales-access';
import { canReadQuotes, canUseQuotes } from '../../modules/core-quote/scopes';

type Ctx = any;

export async function viewerOr403(c: Ctx) {
  const viewer = await getViewer(c);
  if (!viewer.me) throw Object.assign(new Error('Authentication required'), { status: 401 });
  if (!canUseQuotes(viewer)) throw Object.assign(new Error('sales access required'), { status: 403 });
  return viewer;
}

/** Quotation readers, including Management Panel oversight. Writes that modify
 *  the quotation itself still use viewerOr403/managerOr403. */
export async function viewerReadOr403(c: Ctx) {
  const viewer = await getViewer(c);
  if (!viewer.me) throw Object.assign(new Error('Authentication required'), { status: 401 });
  if (!canReadQuotes(viewer)) throw Object.assign(new Error('sales access required'), { status: 403 });
  return viewer;
}

export async function managerOr403(c: Ctx) {
  if (!(await requireSalesManager(c))) throw Object.assign(new Error('sales-head or root only'), { status: 403 });
}

export type CoreQuoteApp = Hono<{ Bindings: Bindings }>;
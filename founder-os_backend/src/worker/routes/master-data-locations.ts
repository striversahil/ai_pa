// routes/master-data-locations.ts — Customer Master state/city/pincode picker
// vocabulary + pincode confirmation endpoint (moved from master-data.ts to keep
// that route module under the 400-line split threshold).
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { requireViewer } from '../viewer';
import { writeError } from '../http';
import { getLocationOptions, lookupPincodeLocation } from '../../modules/master-data/locations';

function fail(c: any, e: unknown) {
  return writeError(c, e, 'request failed', { rethrowUnknown: true });
}

export function registerMasterLocationRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // Pincode → default state/city/region/coordinates (new client + new-account
  // request). Any signed-in viewer may read it, like the location vocabulary.
  app.get('/api/master-data/locations/pincode', async (c) => {
    try {
      await requireViewer(c);
      const pin = String(c.req.query('pin') ?? c.req.query('pincode') ?? '');
      const hit = await lookupPincodeLocation(pin);
      if (!hit) return c.json({ error: 'Pincode not found in the India geography map' }, 404);
      return c.json(hit);
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── State / city picker vocabulary (India geography map + live book) ─────
  // The manual New client form, the enquiry new-account request and the
  // record drawer must offer the SAME values the catalog/book holds, so
  // state/city are selection fields instead of free text. Any signed-in viewer
  // may read it: the enquiry form is used by agents without a master grant.
  app.get('/api/master-data/locations', async (c) => {
    try {
      await requireViewer(c);
      return c.json(await getLocationOptions(
        String(c.req.query('country') ?? ''),
        String(c.req.query('state') ?? ''),
      ));
    } catch (e) {
      return fail(c, e);
    }
  });
}

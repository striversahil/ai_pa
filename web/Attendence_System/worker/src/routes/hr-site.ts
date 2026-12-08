import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireHr } from "../lib/auth";
import { randomBase64Url } from "../lib/crypto";
import { cleanText, jsonError, readJson, requireString } from "../lib/http";
import { qrPayload, validCoordinates } from "../lib/geo";
import { nowIso } from "../lib/time";
import { getActiveQr, getActiveSite, publicSite, type QrRow, type SiteRow } from "../lib/attendance-service";

const app = new Hono<AppEnv>();

function viewSite(site: SiteRow, qr: QrRow | null) {
  return {
    id: site.id,
    name: site.name,
    latitude: site.latitude,
    longitude: site.longitude,
    radiusM: site.radiusM,
    maxAccuracyM: site.maxAccuracyM,
    active: site.active,
    updatedAt: site.updatedAt,
    qr: qr ? { id: qr.id, payload: qrPayload(qr.token), createdAt: qr.createdAt } : null,
  };
}

app.get("/hr/site", requireHr, async (c) => {
  const site = await getActiveSite(c.env.DB);
  const qr = site ? await getActiveQr(c.env.DB, site.id) : null;
  return c.json({ site: site ? viewSite(site, qr) : null, summary: publicSite(site), qrActive: Boolean(qr) });
});

interface SiteBody {
  name?: string;
  latitude?: number;
  longitude?: number;
  radiusM?: number;
  maxAccuracyM?: number;
}

app.put("/hr/site", requireHr, async (c) => {
  const body = await readJson<SiteBody>(c);
  const name = requireString(body?.name, 80);
  if (!name || name.length < 2) return jsonError(c, 400, "bad_name", "Give the office location a name.");
  const latitude = Number(body?.latitude);
  const longitude = Number(body?.longitude);
  const radiusM = Math.round(Number(body?.radiusM));
  const maxAccuracyM = Math.round(Number(body?.maxAccuracyM));
  if (!validCoordinates(latitude, longitude)) return jsonError(c, 400, "bad_location", "Choose a valid latitude and longitude.");
  if (!Number.isFinite(radiusM) || radiusM < 25 || radiusM > 1000) return jsonError(c, 400, "bad_radius", "Geofence must be between 25 m and 1,000 m.");
  if (!Number.isFinite(maxAccuracyM) || maxAccuracyM < 10 || maxAccuracyM > 200) return jsonError(c, 400, "bad_accuracy", "Accuracy limit must be between 10 m and 200 m.");
  const existing = await c.env.DB.prepare("SELECT * FROM AttendanceSite ORDER BY updatedAt DESC LIMIT 1").first<SiteRow>();
  const now = nowIso();
  if (existing) {
    await c.env.DB.prepare(
      "UPDATE AttendanceSite SET name = ?, latitude = ?, longitude = ?, radiusM = ?, maxAccuracyM = ?, active = 1, updatedAt = ? WHERE id = ?",
    ).bind(name, latitude, longitude, radiusM, maxAccuracyM, now, existing.id).run();
  } else {
    await c.env.DB.prepare(
      "INSERT INTO AttendanceSite (id, name, latitude, longitude, radiusM, maxAccuracyM, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
    ).bind(crypto.randomUUID(), name, latitude, longitude, radiusM, maxAccuracyM, now, now).run();
  }
  const site = await getActiveSite(c.env.DB);
  if (!site) return jsonError(c, 500, "save_failed", "Could not save the office location.");
  const qr = await getActiveQr(c.env.DB, site.id);
  return c.json({ ok: true, site: viewSite(site, qr) });
});

async function createQr(env: AppEnv["Bindings"], siteId: string): Promise<QrRow> {
  const id = crypto.randomUUID();
  const token = randomBase64Url(32);
  const now = nowIso();
  await env.DB.prepare(
    "INSERT INTO AttendanceQr (id, siteId, token, active, createdBy, createdAt, rotatedAt) VALUES (?, ?, ?, 1, 'HR', ?, NULL)",
  ).bind(id, siteId, token, now).run();
  return { id, siteId, token, active: 1, createdAt: now };
}

app.post("/hr/qr", requireHr, async (c) => {
  const site = await getActiveSite(c.env.DB);
  if (!site) return jsonError(c, 400, "no_site", "Set the office location before generating a QR.");
  let qr = await getActiveQr(c.env.DB, site.id);
  if (!qr) qr = await createQr(c.env, site.id);
  return c.json({ ok: true, site: publicSite(site), qr: { id: qr.id, payload: qrPayload(qr.token), createdAt: qr.createdAt } });
});

app.post("/hr/qr/rotate", requireHr, async (c) => {
  const site = await getActiveSite(c.env.DB);
  if (!site) return jsonError(c, 400, "no_site", "Set the office location before generating a QR.");
  const now = nowIso();
  await c.env.DB.prepare("UPDATE AttendanceQr SET active = 0, rotatedAt = ? WHERE siteId = ? AND active = 1")
    .bind(now, site.id)
    .run();
  const qr = await createQr(c.env, site.id);
  return c.json({ ok: true, site: publicSite(site), qr: { id: qr.id, payload: qrPayload(qr.token), createdAt: qr.createdAt } });
});

app.post("/hr/qr/disable", requireHr, async (c) => {
  const site = await getActiveSite(c.env.DB);
  if (!site) return jsonError(c, 400, "no_site", "No office location is configured.");
  await c.env.DB.prepare("UPDATE AttendanceQr SET active = 0, rotatedAt = ? WHERE siteId = ? AND active = 1")
    .bind(nowIso(), site.id)
    .run();
  return c.json({ ok: true, qrActive: false });
});

export default app;

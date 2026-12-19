# Controlled OSRM / Valhalla-compatible road router (recommended production primary)

Founder OS no longer depends on the public OSRM demo as its only router. The Worker tries the configured `OSRM_BASE_URL` first, then OSRM-compatible fallbacks with a cooldown after 403/429. For a production availability guarantee, run your own OSRM instance and set `OSRM_BASE_URL` to its HTTPS origin.

## OSRM with an India extract

```bash
# On a small VM/container host (2 vCPU / 4 GB RAM is a practical starting point)
curl -O https://download.geofabrik.de/asia/india-latest.osm.pbf
docker run -t -v "$PWD:/data" osrm/osrm-backend osrm-extract -p /opt/osrm-backend/profiles/car.lua /data/india-latest.osm.pbf
docker run -t -v "$PWD:/data" osrm/osrm-backend osrm-partition /data/india-latest.osrm
docker run -t -v "$PWD:/data" osrm/osrm-backend osrm-customize /data/india-latest.osrm
docker run -d --restart unless-stopped -p 5000:5000 -v "$PWD:/data" osrm/osrm-backend \
  osrm-routed --algorithm mld /data/india-latest.osrm
```

Put the endpoint behind HTTPS (reverse proxy or Cloudflare Tunnel) and set the Worker variable/secret:

```bash
cd founder-os_backend
printf '%s' 'https://routing.example.com' | npx wrangler secret put OSRM_BASE_URL
```

The endpoint must speak the OSRM HTTP API (`/route/v1/driving/...` and `/table/v1/driving/...`). The built-in fallback chain (`routing.openstreetmap.de`, then the public demo last) remains in place while the controlled instance is being provisioned, but public providers have no SLA.

import type { PagesFunction } from "@cloudflare/workers-types";

// Pages Function: /api/* is proxied to the Founder OS worker from THIS origin.
//
// The app is a static build, so a baked API hostname used to be the only way to
// reach the server - and when that worker was retired every device call failed
// with "Could not reach the attendance server". Calling our own /api keeps the
// build host-agnostic (API_WORKER_URL overrides the target) and removes CORS.
export const onRequest: PagesFunction = async ({ request, env }) => {
  const target = (env.API_WORKER_URL as string) || "https://founder-os-worker.connect-bui2.workers.dev";
  const url = new URL(request.url);
  const dest = new URL("/api" + url.pathname.replace(/^\/api/, "") + url.search, target);
  const upstream = new Request(dest.toString(), request);
  upstream.headers.set("origin", target);
  const response = await fetch(upstream);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

import { getCloudflareContext } from "@opennextjs/cloudflare";

export function envValue(name: string): string | undefined {
  try {
    const value = (getCloudflareContext().env as Record<string, unknown>)[name];
    if (typeof value === "string") return value;
  } catch {
    // Fall through to process.env outside a Cloudflare request context.
  }
  return process.env[name];
}

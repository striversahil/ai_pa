# On-demand route optimizer (optional)

Tiny zero-dependency Node service that solves a road-duration matrix with nearest-neighbour + 2-opt. It is optional: Founder OS's `/api/field-logger/next-visit` already uses the same solver inside the Worker and only calls this service when `OPTIMIZER_URL` is set.

## Container / Cloudflare Containers

Build locally:

```bash
docker build -t founder-os-optimizer deploy/optimizer
docker run --rm -p 8080:8080 founder-os-optimizer
```

If deployed as a Cloudflare Container (Workers Paid required), use an on-demand container Worker with a short sleep timeout so billing stops immediately after use:

```ts
import { Container, getContainer } from "@cloudflare/containers";

export class OptimizerContainer extends Container {
  defaultPort = 8080;
  sleepAfter = "30s"; // stop billing shortly after the request finishes
}

export default {
  async fetch(request: Request, env: { OPTIMIZER: DurableObjectNamespace }) {
    if (new URL(request.url).pathname !== "/optimize") return new Response("Not found", { status: 404 });
    const container = getContainer(env.OPTIMIZER, "field-optimizer");
    return container.fetch(request);
  },
};
```

Then set `OPTIMIZER_URL` on the Founder OS worker to the optimizer Worker URL. The Worker falls back to its local solver if the container is unavailable.

Cost control: keep `sleepAfter` at 30–60 seconds, call the optimizer only from the explicit "Next best visit" button, and cache/reuse the returned route on the phone. There is no cron or pre-warm.

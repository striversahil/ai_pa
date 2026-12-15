import openNextWorker from "./.open-next/worker.js";

const DEFAULT_ORIGIN = "https://ap-flow.connect-bui2.workers.dev";

export default {
  fetch(request, env, ctx) {
    return openNextWorker.fetch(request, env, ctx);
  },

  scheduled(_controller, env, ctx) {
    const origin = env.APP_URL || DEFAULT_ORIGIN;
    const request = new Request(new URL("/api/jobs/tick", origin), {
      method: "POST",
      headers: {
        "x-cron-secret": env.CRON_SECRET || "",
      },
    });
    ctx.waitUntil(openNextWorker.fetch(request, env, ctx));
  },
};

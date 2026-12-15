import { after } from "next/server";

export async function enqueueCampaign(campaignId: string): Promise<void> {
  const work = async (): Promise<void> => {
    const { runCampaignSlice } = await import("./runner");
    const deadline = Date.now() + 20000;
    for (let tick = 0; tick < 4; tick += 1) {
      const result = await runCampaignSlice(campaignId, 30, deadline);
      if (result.done || Date.now() >= deadline) break;
    }
  };
  try {
    after(work);
  } catch {
    void work();
  }
}

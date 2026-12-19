import { afterEach, describe, expect, it, vi } from "vitest";
import {
  markMessageRead,
  sendContactsMessage,
  sendInteractiveMessage,
  sendLocationMessage,
  sendMediaMessage,
  sendReactionMessage,
} from "../src/lib/meta";
import type { MetaConfig } from "../src/lib/types";

const config: MetaConfig = {
  wabaId: "waba_1",
  phoneNumberId: "phone_1",
  appId: "app_1",
  graphVersion: "v27.0",
  verifyToken: "verify",
  accessToken: "token_1",
  appSecret: "secret_1",
};

function mockFetch(responseBody: unknown = { messages: [{ id: "wamid.test" }] }) {
  const calls: Array<{ url: string; body: Record<string, unknown> | null }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body && typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ url: String(input), body });
      return new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    })
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("direct WhatsApp Cloud API clients", () => {
  it("sends media by link with caption and filename", async () => {
    const calls = mockFetch();
    const result = await sendMediaMessage(config, {
      to: "+919876543210",
      type: "document",
      link: "https://example.com/a.pdf",
      caption: "Invoice",
      filename: "invoice.pdf",
    });
    expect(result).toEqual({ wamid: "wamid.test", status: "SENT" });
    expect(calls[0].url).toContain("/v27.0/phone_1/messages");
    expect(calls[0].url).toContain("appsecret_proof=");
    expect(calls[0].body).toMatchObject({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "+919876543210",
      type: "document",
      document: { link: "https://example.com/a.pdf", caption: "Invoice", filename: "invoice.pdf" },
    });
  });

  it("sends media by Meta media id", async () => {
    const calls = mockFetch();
    await sendMediaMessage(config, { to: "+919876543210", type: "image", mediaId: "12345", caption: "Hi" });
    expect(calls[0].body).toMatchObject({ type: "image", image: { id: "12345", caption: "Hi" } });
  });

  it("passes interactive objects through", async () => {
    const calls = mockFetch();
    const interactive = {
      type: "button",
      body: { text: "Pick one" },
      action: { buttons: [{ type: "reply", reply: { id: "a", title: "A" } }] },
    };
    await sendInteractiveMessage(config, { to: "+919876543210", interactive });
    expect(calls[0].body).toMatchObject({ type: "interactive", interactive });
  });

  it("sends location, contacts, reactions and read receipts", async () => {
    const calls = mockFetch();
    await sendLocationMessage(config, {
      to: "+919876543210",
      latitude: 28.6,
      longitude: 77.2,
      name: "Office",
      address: "Delhi",
    });
    await sendContactsMessage(config, {
      to: "+919876543210",
      contacts: [{ name: { formatted_name: "Support" } }],
    });
    await sendReactionMessage(config, { to: "+919876543210", messageId: "wamid.1", emoji: "👍" });
    expect(calls[0].body).toMatchObject({ type: "location", location: { latitude: 28.6, longitude: 77.2, name: "Office" } });
    expect(calls[1].body).toMatchObject({ type: "contacts" });
    expect(calls[2].body).toMatchObject({ type: "reaction", reaction: { message_id: "wamid.1", emoji: "👍" } });

    const readCalls = mockFetch({ success: true });
    const read = await markMessageRead(config, { messageId: "wamid.1", typingIndicator: true });
    expect(read).toEqual({ success: true });
    expect(readCalls[0].body).toMatchObject({
      messaging_product: "whatsapp",
      status: "read",
      message_id: "wamid.1",
      typing_indicator: { type: "text" },
    });
  });
});

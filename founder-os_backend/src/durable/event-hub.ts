// EventHub Durable Object — live-event fan-out for dashboards.
// One instance exists (idFromName('global')). Dashboards open a WebSocket via
// GET /api/events; write paths POST /broadcast and connected clients receive the
// JSON event instantly.
//
// Scoping (OPERATIONS_PLATFORM_PLAN.md §11.3 — a hard Phase 2 gate): a socket is
// accepted with tags (`user:<authUserId>`, `emp:<employeeKey>`). A broadcast may
// carry `__tags`; when it does, the frame is delivered ONLY to sockets holding
// one of those tags via getWebSockets(tag). A tagless broadcast (legacy
// `data-changed`) still fans out to every socket, preserving existing dashboards.
//
// Uses the WebSocket Hibernation API: between messages the runtime evicts the
// object from memory, so idle connections cost ~0 duration on Workers Free.

export class EventHub {
  state: DurableObjectState;

  constructor(state: DurableObjectState, _env: unknown) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/stream') {
      const upgrade = request.headers.get('upgrade');
      if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return new Response('expected websocket upgrade', { status: 426 });
      }
      const tags = url.searchParams.getAll('tag').map((t) => String(t || '').trim()).filter(Boolean);
      const pair = new WebSocketPair();
      // Accept with the socket's scope tags (empty array = untagged legacy socket).
      this.state.acceptWebSocket(pair[1], tags);
      try {
        pair[1].send(JSON.stringify({ type: 'hello', ts: Date.now() }));
      } catch {}
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const raw = await request.text();
      let body: any = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = { type: 'raw', raw };
      }
      const tags: string[] = Array.isArray(body.__tags)
        ? body.__tags.map((t: unknown) => String(t || '').trim()).filter(Boolean)
        : [];
      // Never forward the routing key to the client payload.
      const { __tags, __tag, ...payload } = body;
      const out = JSON.stringify(payload);

      let targets: Set<WebSocket>;
      if (tags.length) {
        targets = new Set<WebSocket>();
        for (const tag of [...new Set(tags)]) {
          for (const ws of this.state.getWebSockets(tag)) targets.add(ws);
        }
      } else {
        targets = new Set<WebSocket>(this.state.getWebSockets());
      }

      let clients = 0;
      let failed = 0;
      for (const ws of targets) {
        try {
          ws.send(out);
          clients++;
        } catch {
          failed++;
        }
      }
      return new Response(JSON.stringify({ ok: true, clients, failed, scoped: tags.length > 0 }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    return new Response('not found', { status: 404 });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (message === 'ping') {
      try {
        ws.send('pong');
      } catch {}
    }
  }

  webSocketError(_ws: WebSocket): void {}
}
// ─────────────────────────────────────────────────────────────────────────────
// routes/chat.ts — team chat (Discord-style channels), reactions, typing,
// file attachments.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { chatMe, chatSend, ChatRoutes, createChatStore, resolveLinkedSender, broadcastLive, LiveEvent, isApproved, MAX_ATTACHMENT_BYTES, type Bindings } from '../context';
import { readBody } from '../http';
import { isRootId, loadD1ChatNameLookup, presentChatMessage } from '../../modules/chat/display';
import { sanitizeMentionIds } from '../../modules/chat/mentions';
import { notifyMentioned } from '../../modules/chat/mention-notify';
import type { ChatChannel } from '../../modules/chat/store';
import { writeLog } from '../../shared/core-log';
import { dispatchOps } from '../../modules/ops/dispatch';
type ChatApp = Hono<{ Bindings: Bindings }>;

/** Best-effort mention bell without delaying the send response. */
function queueMentionNotify(c: any, work: Promise<void>): void {
  if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(work.catch(() => {}));
  else void work;
}

/**
 * Ledger entry for a sent chat message (P2-8). Best-effort: `chat_message` is
 * already the durable record, so the `core_log` row is the event source the
 * dispatcher tails — not the only copy. Keyed on the message id, so a replay
 * (inline + cron) is idempotent.
 */
function logChatMessage(
  c: any,
  m: any,
  channelId: string,
  senderId: string,
  body: string,
  attachmentCount: number,
): void {
  const entry = {
    id: `chat:${m?.id}`,
    domain: 'messaging',
    entityType: 'chat_message',
    entityId: String(m?.id ?? ''),
    refId: String(channelId ?? ''),
    action: 'sent',
    eventType: 'message.sent',
    actorId: String(senderId ?? ''),
    actorType: 'USER' as const,
    source: 'UI' as const,
    changes: { channelId, bodyChars: String(body ?? '').length, attachments: Number(attachmentCount) || 0 },
  };
  const work = (async () => {
    try {
      await writeLog(c.env.DB, entry);
      await dispatchOps(c.env, [entry]);
    } catch {
      /* the ledger is a reaction, never a send failure */
    }
  })();
  if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(work);
  else void work;
}

async function channelLabelForNotify(store: any, channelId: string): Promise<string> {
  try {
    const ch = (await store.getChannel(channelId)) as ChatChannel | null;
    if (!ch) return "team chat";
    return ch.type === "dm" ? "a direct message" : `#${ch.name}`;
  } catch {
    return "team chat";
  }
}

export function registerChatRoutes(app: ChatApp): void {

  app.get('/api/chat/channels', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await ChatRoutes.chatListChannels(createChatStore(c.env), me);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/chat/users', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await ChatRoutes.chatListUsers(createChatStore(c.env), me);
    const names = await loadD1ChatNameLookup(c.env.DB);
    const body = Array.isArray(r.body) ? r.body.filter((u: any) => !isRootId(names, u.id)) : r.body;
    return c.json(body, r.status as any);
  });
  // Own chat identity: the auth row may carry a Google name, so the UI must
  // render the same HR display name as every message author.
  app.get('/api/chat/me', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const names = await loadD1ChatNameLookup(c.env.DB);
    if (isRootId(names, me.user.id)) return c.json({ error: 'This action is not available' }, 403);
    return c.json({
      ...me.user,
      name: names.byId.get(String(me.user.id)) ?? me.user.displayName ?? me.user.name,
    });
  });
  app.post('/api/chat/dm', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const names = await loadD1ChatNameLookup(c.env.DB);
    if (isRootId(names, me.user.id) || isRootId(names, body.userId)) {
      return c.json({ error: 'This action is not available' }, 403);
    }
    const r = await ChatRoutes.chatCreateDm(createChatStore(c.env), me, body.userId);
    return c.json(r.body, r.status as any);
  });
  app.post('/api/chat/channels', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const names = await loadD1ChatNameLookup(c.env.DB);
    if (Array.isArray(body.memberIds)) {
      body.memberIds = body.memberIds.filter((id: unknown) => !isRootId(names, id));
    }
    const r = await ChatRoutes.chatCreateChannel(createChatStore(c.env), me, body);
    chatSend(c, r);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/chat/channels/:id/messages', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const channelId = c.req.param('id') ?? '';
    const store = createChatStore(c.env);
    if (!(await store.canAccessChannel(channelId, me.user.id, me.isAdmin))) {
      return c.json({ error: "You don't have access to this channel" }, 403);
    }
    // Fast path: serve from the channel's ChatRoom Durable Object (in-memory).
    if (c.env.CHAT_ROOM) {
      const doId = c.env.CHAT_ROOM.idFromName(channelId);
      const stub = c.env.CHAT_ROOM.get(doId);
      const doUrl = `https://room/messages?channelId=${encodeURIComponent(channelId)}&limit=${encodeURIComponent(c.req.query('limit') || '50')}${c.req.query('before') ? `&before=${encodeURIComponent(c.req.query('before') || '')}` : ''}`;
      const r = await stub.fetch(new Request(doUrl, { method: 'GET' }));
      if (r.ok) {
        const names = await loadD1ChatNameLookup(c.env.DB);
        const rows = await r.json() as any[];
        const visible = rows.filter((m) => !isRootId(names, m.senderId)).map((m) => presentChatMessage(m, names));
        return c.json(visible);
      }
    }
    // Fallback to D1 (DO unavailable / dev).
    const r = await ChatRoutes.chatListMessages(store, me, channelId, c.req.query('before') ?? null, c.req.query('limit') ?? null);
    const names = await loadD1ChatNameLookup(c.env.DB);
    const rows = Array.isArray(r.body) ? r.body.filter((m: any) => !isRootId(names, m.senderId)).map((m: any) => presentChatMessage(m, names)) : r.body;
    return c.json(rows, r.status as any);
  });
  app.post('/api/chat/channels/:id/messages', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const channelId = c.req.param('id') ?? '';
    const text = String(body.body || '').trim();
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    if (!text && attachments.length === 0) return c.json({ error: 'body or attachment required' }, 400);
    if (!isApproved(me)) return c.json({ error: 'Approval required before you can chat' }, 403);
    const names = await loadD1ChatNameLookup(c.env.DB);
    if (isRootId(names, me.user.id)) return c.json({ error: 'This action is not available' }, 403);
    const store = createChatStore(c.env);
    if (!(await store.canAccessChannel(channelId, me.user.id, me.isAdmin))) {
      return c.json({ error: "You don't have access to this channel" }, 403);
    }

    // @-mentions: member-only, never self/root (sanitized once for both paths).
    const sender = await resolveLinkedSender(c.env.DB, me.user);
    const members = await store.listChannelMembers(channelId);
    const mentionedUserIds = sanitizeMentionIds(body.mentionedUserIds, {
      memberIds: members.map((m) => m.id),
      senderId: sender.senderId,
      rootIds: names.rootIds,
    });

    // Fast path: write through the ChatRoom DO (in-memory + durable D1).
    if (c.env.CHAT_ROOM) {
      const doId = c.env.CHAT_ROOM.idFromName(channelId);
      const stub = c.env.CHAT_ROOM.get(doId);
      const payload = {
        channelId, senderId: sender.senderId,
        senderName: names.byId.get(String(sender.senderId)) ?? sender.senderName,
        senderPicture: sender.senderPicture, body: text, attachments,
        replyToId: body.replyToId ? Number(body.replyToId) : null,
        mentionedUserIds,
      };
      const r = await stub.fetch(new Request(`https://room/messages?channelId=${encodeURIComponent(channelId)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      }));
      if (r.ok) {
        const msg = presentChatMessage(await r.json(), names);
        broadcastLive(c, LiveEvent.Chat, { action: 'created', channelId, message: msg });
        logChatMessage(c, msg, channelId, sender.senderId, text, attachments.length);
        queueMentionNotify(c, (async () => {
          const label = await channelLabelForNotify(store, channelId);
          await notifyMentioned(c.env.DB, {
            channelLabel: label, messageId: msg.id, senderId: sender.senderId,
            senderName: msg.senderName || sender.senderName, body: text, mentionedIds: mentionedUserIds,
          }, c.env);
        })());
        return c.json(msg, 201);
      }
    }
    // Fallback to the store (DO unavailable / dev).
    const meAsSender = {
      ...me,
      user: {
        ...me.user,
        id: sender.senderId,
        name: names.byId.get(String(sender.senderId)) ?? sender.senderName,
        picture: sender.senderPicture,
      },
    };
    const r = await ChatRoutes.chatSendMessage(store, meAsSender, channelId, { ...body, mentionedUserIds });
    const presented = r.status === 201 ? presentChatMessage(r.body, names) : r.body;
    chatSend(c, { ...r, body: presented });
    if (r.status === 201) logChatMessage(c, presented, channelId, sender.senderId, text, attachments.length);
    if (r.status === 201 && mentionedUserIds.length > 0) {
      queueMentionNotify(c, (async () => {
        const label = await channelLabelForNotify(store, channelId);
        await notifyMentioned(c.env.DB, {
          channelLabel: label, messageId: presented.id, senderId: sender.senderId,
          senderName: presented.senderName || sender.senderName, body: text, mentionedIds: mentionedUserIds,
        }, c.env);
      })());
    }
    return c.json(presented, r.status as any);
  });
  app.post('/api/chat/channels/:id/read', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const r = await ChatRoutes.chatMarkRead(createChatStore(c.env), me, c.req.param('id') ?? '', body.lastReadId ? Number(body.lastReadId) : null);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/chat/channels/:id/members', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await ChatRoutes.chatListChannelMembers(createChatStore(c.env), me, c.req.param('id') ?? '');
    return c.json(r.body, r.status as any);
  });
  app.post('/api/chat/channels/:id/members', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const names = await loadD1ChatNameLookup(c.env.DB);
    const userIds = Array.isArray(body.userIds)
      ? body.userIds.filter((id: unknown) => !isRootId(names, id))
      : [];
    const r = await ChatRoutes.chatAddChannelMembers(createChatStore(c.env), me, c.req.param('id') ?? '', userIds);
    return c.json(r.body, r.status as any);
  });
  app.delete('/api/chat/channels/:id/members/:userId', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await ChatRoutes.chatRemoveChannelMember(createChatStore(c.env), me, c.req.param('id') ?? '', c.req.param('userId') ?? '');
    return c.json(r.body, r.status as any);
  });
  app.patch('/api/chat/messages/:id', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const store = createChatStore(c.env);
    const r = await ChatRoutes.chatUpdateMessage(store, me, c.req.param('id') ?? '', await readBody(c));
    chatSend(c, r);
    // Edits only notify freshly added tags (removed tags stay silent).
    const added = (r.live?.extra as any)?.addedMentions as string[] | undefined;
    if (r.status === 200 && Array.isArray(added) && added.length > 0) {
      queueMentionNotify(c, (async () => {
        const extra = (r.live?.extra ?? {}) as { channelId?: string };
        const label = await channelLabelForNotify(store, extra.channelId ?? '');
        const names = await loadD1ChatNameLookup(c.env.DB);
        await notifyMentioned(c.env.DB, {
          channelLabel: label, messageId: r.body?.id, senderId: me.user.id,
          senderName: names.byId.get(String(me.user.id)) ?? me.user.name ?? me.user.email,
          body: String(r.body?.body ?? ''), mentionedIds: added,
        }, c.env);
      })());
    }
    return c.json(r.body, r.status as any);
  });
  app.delete('/api/chat/messages/:id', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await ChatRoutes.chatDeleteMessage(createChatStore(c.env), me, c.req.param('id') ?? '');
    chatSend(c, r);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/chat/channels/:id/reactions', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await ChatRoutes.chatListReactions(createChatStore(c.env), me, c.req.param('id') ?? '');
    return c.json(r.body, r.status as any);
  });
  app.post('/api/chat/messages/:id/reactions', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const names = await loadD1ChatNameLookup(c.env.DB);
    if (isRootId(names, me.user.id)) return c.json({ error: 'This action is not available' }, 403);
    const r = await ChatRoutes.chatToggleReaction(createChatStore(c.env), me, c.req.param('id') ?? '', String(body.emoji || ''));
    chatSend(c, r);
    return c.json(r.body, r.status as any);
  });

  // Typing indicator — fire-and-forget, no persistence.
  app.post('/api/chat/typing', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const channelId = String(body.channelId || '');
    if (!channelId) return c.json({ error: 'channelId required' }, 400);
    const names = await loadD1ChatNameLookup(c.env.DB);
    if (isRootId(names, me.user.id)) return c.json({ error: 'This action is not available' }, 403);
    broadcastLive(c, LiveEvent.Chat, {
      action: 'typing',
      channelId,
      userId: me.user.id,
      userName: names.byId.get(String(me.user.id)) || me.user.name || me.user.email,
    });
    return c.json({ ok: true });
  });

  // ── Chat file attachments (Workers KV) ─────────────────────────────────────
  app.post('/api/chat/files', async (c) => {
    const me = await chatMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    if (!isApproved(me)) return c.json({ error: 'Approval required' }, 403);
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: 'Expected multipart/form-data' }, 400);
    }
    const file = form.get('file');
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ error: 'File too large (max 20MB)' }, 413);
    const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const key = `${crypto.randomUUID()}${ext ? '.' + ext : ''}`;
    const data = await file.arrayBuffer();
    await c.env.CHAT_FILES.put(key, data, { metadata: { name: file.name, type: file.type || 'application/octet-stream' } });
    return c.json({ key, name: file.name, size: file.size, type: file.type || 'application/octet-stream', url: `/api/chat/files/${key}` }, 201);
  });

  app.get('/api/chat/files/:key', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const key = c.req.param('key') ?? '';
    const obj = await c.env.CHAT_FILES.getWithMetadata(key, 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'File not found' }, 404);
    const meta = (obj.metadata || {}) as { name?: string; type?: string };
    const type = meta.type || 'application/octet-stream';
    const name = meta.name || key;
    const headers = new Headers();
    headers.set('Content-Type', type);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    const inline = /^image\/|^video\/|^audio\/|^text\/|^application\/pdf$/.test(type);
    if (!inline) headers.set('Content-Disposition', `attachment; filename="${name.replace(/["\\]/g, '')}"`);
    return new Response(obj.value, { headers });
  });
}
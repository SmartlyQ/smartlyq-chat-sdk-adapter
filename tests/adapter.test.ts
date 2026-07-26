import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';
import { SmartlyQ } from '@smartlyqofficial/node';

import { createAdapter, toFetchHandler, verifySignature } from '../src/index';

const SECRET = 'whsec_xxxxxxxxxxxxxxxx';

function sign(rawBody: string, secret = SECRET, timestamp = Math.floor(Date.now() / 1000)) {
  const hmac = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return `t=${timestamp},v1=${hmac}`;
}

function envelope(event: string, data: Record<string, unknown>) {
  return JSON.stringify({ id: 'evt_1', event, created_at: '2026-07-26T00:00:00Z', data });
}

function mockedClient() {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({
      method: init?.method ?? 'GET',
      path: url.pathname.replace(/^\/v1/, ''),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (url.pathname.endsWith('/social/comments')) {
      return jsonResponse({
        success: true,
        data: {
          posts: [
            {
              comments: [
                { id: 987, remote_comment_id: 'rc_42' },
                { id: 988, remote_comment_id: 'rc_43' },
              ],
            },
          ],
        },
        pagination: { pages: 1 },
      });
    }
    return jsonResponse({ success: true, data: {} });
  };
  const client = new SmartlyQ({ apiKey: 'sqk_test_xxxxxxxxxxxx', fetch: fetchMock, maxRetries: 0 });
  return { client, calls };
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('verifySignature', () => {
  it('accepts a valid signature', () => {
    const body = envelope('webhook.test', {});
    expect(verifySignature(body, sign(body), SECRET)).toBe(true);
  });

  it('rejects a tampered body', () => {
    const body = envelope('webhook.test', {});
    expect(verifySignature(body + 'x', sign(body), SECRET)).toBe(false);
  });

  it('rejects a wrong secret', () => {
    const body = envelope('webhook.test', {});
    expect(verifySignature(body, sign(body, 'whsec_wrongwrongwrong'), SECRET)).toBe(false);
  });

  it('rejects an expired timestamp', () => {
    const body = envelope('webhook.test', {});
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect(verifySignature(body, sign(body, SECRET, old), SECRET)).toBe(false);
  });

  it('rejects a missing header', () => {
    expect(verifySignature('{}', undefined, SECRET)).toBe(false);
  });
});

describe('SmartlyQChatAdapter', () => {
  it('rejects unsigned deliveries with 401', async () => {
    const adapter = createAdapter({ webhookSecret: SECRET, client: mockedClient().client });
    const result = await adapter.handleWebhook(envelope('message.received', {}), 't=1,v1=bad');
    expect(result.status).toBe(401);
  });

  it('normalizes message.received and replies via the thread', async () => {
    const { client, calls } = mockedClient();
    const adapter = createAdapter({ webhookSecret: SECRET, client });
    let seen: string | undefined;
    adapter.onMessage(async ({ message, thread }) => {
      seen = message.text;
      expect(message.threadId).toBe('smartlyq:conv_9');
      expect(message.platform).toBe('instagram');
      await thread.post('Hello back!');
    });

    const body = envelope('message.received', {
      platform: 'instagram',
      account_name: 'My Brand',
      conversation_id: 'conv_9',
      message_id: 'msg_1',
      sender_name: 'Alex',
      content: 'Hi there',
      sent_at: '2026-07-26T00:00:00Z',
    });
    const result = await adapter.handleWebhook(body, sign(body));

    expect(result.status).toBe(200);
    expect(seen).toBe('Hi there');
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      path: '/social/conversations/conv_9/messages',
      body: { text: 'Hello back!' },
    });
  });

  it('replies to a comment by resolving the internal id', async () => {
    const { client, calls } = mockedClient();
    const adapter = createAdapter({ webhookSecret: SECRET, client });
    adapter.onComment(async ({ comment, reply }) => {
      expect(comment.authorName).toBe('Sam');
      await reply('Thanks for commenting!');
    });

    const body = envelope('comment.received', {
      platform: 'facebook',
      account_id: 55,
      remote_comment_id: 'rc_42',
      author_name: 'Sam',
      content: 'Nice post',
    });
    const result = await adapter.handleWebhook(body, sign(body));

    expect(result.status).toBe(200);
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      path: '/social/comments/987/reply',
      body: { text: 'Thanks for commenting!' },
    });
  });

  it('acknowledges unrelated events without invoking handlers', async () => {
    const adapter = createAdapter({ webhookSecret: SECRET, client: mockedClient().client });
    let invoked = false;
    adapter.onMessage(() => {
      invoked = true;
    });
    const body = envelope('post.published', { post_id: 1 });
    const result = await adapter.handleWebhook(body, sign(body));
    expect(result.status).toBe(200);
    expect(result.body.ignored).toBe('post.published');
    expect(invoked).toBe(false);
  });

  it('works end to end through the fetch handler', async () => {
    const { client, calls } = mockedClient();
    const adapter = createAdapter({ webhookSecret: SECRET, client }).onMessage(
      async ({ thread }) => {
        await thread.post('auto-reply');
      },
    );
    const handler = toFetchHandler(adapter);

    const body = envelope('message.received', {
      platform: 'facebook',
      conversation_id: 'conv_1',
      message_id: 'm1',
      content: 'yo',
    });
    const response = await handler(
      new Request('https://example.com/api/smartlyq', {
        method: 'POST',
        body,
        headers: { 'X-SmartlyQ-Signature': sign(body) },
      }),
    );

    expect(response.status).toBe(200);
    expect(calls.at(-1)?.path).toBe('/social/conversations/conv_1/messages');
  });
});

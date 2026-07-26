import type { SmartlyQChatAdapter } from './adapter';

/**
 * Wraps the adapter as a fetch-style route handler (Next.js App Router,
 * Remix, Bun, Deno - anything that speaks Request/Response).
 *
 * ```ts
 * // app/api/smartlyq/route.ts
 * export const POST = toFetchHandler(adapter);
 * ```
 */
export function toFetchHandler(adapter: SmartlyQChatAdapter): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    const rawBody = await req.text();
    const result = await adapter.handleWebhook(rawBody, req.headers.get('x-smartlyq-signature'));
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

/**
 * Wraps the adapter for Node's http module or Express.
 *
 * IMPORTANT for Express: mount with a raw body, not the JSON parser -
 * `app.post('/webhooks/smartlyq', express.raw({ type: '*&#47;*' }), toNodeHandler(adapter))`
 * - signature verification needs the exact bytes SmartlyQ sent.
 */
export function toNodeHandler(adapter: SmartlyQChatAdapter) {
  return async (
    req: { headers: Record<string, string | string[] | undefined>; body?: unknown; on?: unknown },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: string) => void },
  ) => {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body.toString('utf8')
      : typeof req.body === 'string'
        ? req.body
        : await readStream(req as NodeJS.ReadableStream & { headers: unknown });
    const header = req.headers['x-smartlyq-signature'];
    const result = await adapter.handleWebhook(rawBody, Array.isArray(header) ? header[0] : header);
    res.statusCode = result.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result.body));
  };
}

function readStream(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
  });
}

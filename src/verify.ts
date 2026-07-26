import { createHmac, timingSafeEqual } from 'node:crypto';

export interface VerifyOptions {
  /** Max allowed age of the signature timestamp in seconds. Default 300. */
  toleranceSeconds?: number;
  /** Override "now" (epoch seconds) - used in tests. */
  now?: number;
}

/**
 * Verifies a SmartlyQ webhook signature.
 *
 * The `X-SmartlyQ-Signature` header carries `t=<timestamp>,v1=<hmac>`, where
 * `<hmac>` is the HMAC-SHA256 of `<timestamp>.<raw-body>` keyed with the
 * endpoint's `whsec_...` secret.
 */
export function verifySignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string,
  options: VerifyOptions = {},
): boolean {
  if (!signatureHeader) return false;

  const parts = new Map(
    signatureHeader.split(',').map((kv) => {
      const idx = kv.indexOf('=');
      return [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] as const;
    }),
  );
  const timestamp = parts.get('t');
  const signature = parts.get('v1');
  if (!timestamp || !signature) return false;

  const tolerance = options.toleranceSeconds ?? 300;
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const age = Math.abs(now - Number(timestamp));
  if (!Number.isFinite(age) || age > tolerance) return false;

  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

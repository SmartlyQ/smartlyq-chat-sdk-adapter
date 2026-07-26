/**
 * SmartlyQ Chat SDK adapter.
 *
 * Build a chatbot on the SmartlyQ unified inbox: SmartlyQ webhooks deliver
 * every incoming DM and comment from all connected platforms; this adapter
 * verifies them, normalizes them, and hands them to your handlers with
 * reply-capable helpers.
 *
 * ```ts
 * import { createAdapter, toFetchHandler } from '@smartlyqofficial/chat-sdk-adapter';
 *
 * const adapter = createAdapter({ webhookSecret: process.env.SMARTLYQ_WEBHOOK_SECRET! })
 *   .onMessage(async ({ message, thread }) => {
 *     await thread.post(`You said: ${message.text}`);
 *   });
 *
 * export const POST = toFetchHandler(adapter); // Next.js App Router
 * ```
 */
export { SmartlyQChatAdapter, createAdapter, type AdapterOptions } from './adapter';
export { toFetchHandler, toNodeHandler } from './http';
export { verifySignature, type VerifyOptions } from './verify';
export {
  encodeThreadId,
  decodeThreadId,
  type WebhookEnvelope,
  type IncomingMessage,
  type IncomingComment,
  type MessageContext,
  type CommentContext,
  type HandleResult,
} from './types';

import { SmartlyQ } from '@smartlyqofficial/node';

import type {
  CommentContext,
  HandleResult,
  IncomingComment,
  IncomingMessage,
  MessageContext,
  WebhookEnvelope,
} from './types';
import { encodeThreadId } from './types';
import { verifySignature, type VerifyOptions } from './verify';

export interface AdapterOptions {
  /** The `whsec_...` signing secret of your SmartlyQ webhook endpoint. */
  webhookSecret: string;
  /** SmartlyQ API key for sending replies. Falls back to SMARTLYQ_API_KEY. */
  apiKey?: string;
  /** Bring your own configured SmartlyQ client instead of apiKey. */
  client?: SmartlyQ;
  /** Signature verification tuning (mostly for tests). */
  verify?: VerifyOptions;
}

type MessageHandler = (ctx: MessageContext) => void | Promise<void>;
type CommentHandler = (ctx: CommentContext) => void | Promise<void>;

/**
 * Routes verified SmartlyQ webhook deliveries to your chat handlers and
 * sends replies through the SmartlyQ API.
 */
export class SmartlyQChatAdapter {
  private readonly secret: string;
  private readonly verifyOptions: VerifyOptions;
  private readonly clientFactory: () => SmartlyQ;
  private client?: SmartlyQ;
  private messageHandlers: MessageHandler[] = [];
  private commentHandlers: CommentHandler[] = [];

  constructor(options: AdapterOptions) {
    if (!options.webhookSecret) {
      throw new Error('Missing webhookSecret (the whsec_... secret of your webhook endpoint).');
    }
    this.secret = options.webhookSecret;
    this.verifyOptions = options.verify ?? {};
    this.client = options.client;
    this.clientFactory = () => new SmartlyQ(options.apiKey ? { apiKey: options.apiKey } : {});
  }

  private sdk(): SmartlyQ {
    this.client ??= this.clientFactory();
    return this.client;
  }

  /** Register a handler for incoming DMs (`message.received`). */
  onMessage(handler: MessageHandler): this {
    this.messageHandlers.push(handler);
    return this;
  }

  /** Register a handler for incoming comments (`comment.received`). */
  onComment(handler: CommentHandler): this {
    this.commentHandlers.push(handler);
    return this;
  }

  /**
   * Verify and process one webhook delivery.
   *
   * Pass the RAW request body string (not parsed JSON) and the value of the
   * `X-SmartlyQ-Signature` header. Returns the HTTP status + body your
   * endpoint should respond with.
   */
  async handleWebhook(rawBody: string, signatureHeader: string | null | undefined): Promise<HandleResult> {
    if (!verifySignature(rawBody, signatureHeader, this.secret, this.verifyOptions)) {
      return { status: 401, body: { ok: false, error: 'invalid signature' } };
    }

    let envelope: WebhookEnvelope;
    try {
      envelope = JSON.parse(rawBody) as WebhookEnvelope;
    } catch {
      return { status: 400, body: { ok: false, error: 'invalid JSON' } };
    }

    switch (envelope.event) {
      case 'message.received':
        await this.dispatchMessage(envelope);
        return { status: 200, body: { ok: true, handled: 'message.received' } };
      case 'comment.received':
        await this.dispatchComment(envelope);
        return { status: 200, body: { ok: true, handled: 'comment.received' } };
      default:
        // Acknowledge everything else (webhook.test, post.published, ...) so
        // deliveries never retry against a chat-only endpoint.
        return { status: 200, body: { ok: true, ignored: envelope.event } };
    }
  }

  private async dispatchMessage(envelope: WebhookEnvelope): Promise<void> {
    const d = envelope.data as Record<string, unknown>;
    const conversationId = String(d.conversation_id ?? '');
    const message: IncomingMessage = {
      threadId: encodeThreadId(conversationId),
      conversationId,
      messageId: String(d.message_id ?? ''),
      remoteMessageId: d.remote_message_id as string | undefined,
      platform: String(d.platform ?? ''),
      accountName: d.account_name as string | undefined,
      senderName: d.sender_name as string | undefined,
      text: String(d.content ?? ''),
      sentAt: d.sent_at as string | undefined,
    };
    const ctx: MessageContext = {
      message,
      thread: {
        id: message.threadId,
        post: (text, options) =>
          this.sdk().messages.send(conversationId, {
            text,
            ...(options?.imageUrl ? { image_url: options.imageUrl } : {}),
          }),
        fetchMessages: (query) => this.sdk().messages.list(conversationId, query),
      },
      raw: envelope,
    };
    for (const handler of this.messageHandlers) await handler(ctx);
  }

  private async dispatchComment(envelope: WebhookEnvelope): Promise<void> {
    const d = envelope.data as Record<string, unknown>;
    const comment: IncomingComment = {
      platform: String(d.platform ?? ''),
      accountId: (d.account_id ?? '') as string | number,
      socialPostId: d.social_post_id as string | number | null | undefined,
      remotePostId: d.remote_post_id as string | undefined,
      remoteCommentId: d.remote_comment_id as string | undefined,
      authorName: d.author_name as string | undefined,
      text: String(d.content ?? ''),
      isReply: d.is_reply as boolean | undefined,
      commentedAt: d.commented_at as string | undefined,
    };
    const ctx: CommentContext = {
      comment,
      reply: (text) => this.replyToComment(comment, text),
      raw: envelope,
    };
    for (const handler of this.commentHandlers) await handler(ctx);
  }

  /**
   * The webhook payload carries the platform's remote comment id; the reply
   * endpoint needs SmartlyQ's internal id - resolve it via the comments list.
   */
  private async replyToComment(comment: IncomingComment, text: string): Promise<unknown> {
    const internalId = await this.resolveCommentId(comment);
    if (internalId === undefined) {
      throw new Error(
        `Could not resolve internal comment id for remote comment ${comment.remoteCommentId} - it may not be synced yet.`,
      );
    }
    return this.sdk().comments.replyTo(String(internalId), { text });
  }

  private async resolveCommentId(comment: IncomingComment): Promise<string | number | undefined> {
    const maxPages = 5;
    for (let page = 1; page <= maxPages; page++) {
      const res = (await this.sdk().comments.list({
        social_account_id: Number(comment.accountId),
        page,
        per_page: 50,
      })) as {
        data?: { posts?: Array<{ comments?: Array<Record<string, unknown>> }> };
        pagination?: { pages?: number };
      };
      for (const post of res?.data?.posts ?? []) {
        for (const c of post.comments ?? []) {
          if (String(c.remote_comment_id) === String(comment.remoteCommentId)) {
            return c.id as string | number;
          }
        }
      }
      if (!res?.pagination?.pages || page >= res.pagination.pages) break;
    }
    return undefined;
  }
}

export function createAdapter(options: AdapterOptions): SmartlyQChatAdapter {
  return new SmartlyQChatAdapter(options);
}

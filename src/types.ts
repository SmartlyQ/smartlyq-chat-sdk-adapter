/** The delivery envelope every SmartlyQ webhook uses. */
export interface WebhookEnvelope<T = Record<string, unknown>> {
  id: string;
  event: string;
  created_at: string;
  data: T;
}

/** Normalized incoming DM (from a `message.received` event). */
export interface IncomingMessage {
  /** Stable thread id: `smartlyq:<conversation_id>` */
  threadId: string;
  conversationId: string;
  messageId: string;
  remoteMessageId?: string;
  platform: string;
  accountName?: string;
  senderName?: string;
  text: string;
  sentAt?: string;
}

/** Normalized incoming comment (from a `comment.received` event). */
export interface IncomingComment {
  platform: string;
  accountId: string | number;
  socialPostId?: string | number | null;
  remotePostId?: string;
  remoteCommentId?: string;
  authorName?: string;
  text: string;
  isReply?: boolean;
  commentedAt?: string;
}

/** Handler context for DMs: the message plus a reply-capable thread. */
export interface MessageContext {
  message: IncomingMessage;
  thread: {
    id: string;
    /** Send a reply into this conversation. */
    post: (text: string, options?: { imageUrl?: string }) => Promise<unknown>;
    /** Fetch recent messages in this conversation. */
    fetchMessages: (query?: Record<string, unknown>) => Promise<unknown>;
  };
  /** The raw webhook envelope, untouched. */
  raw: WebhookEnvelope;
}

/** Handler context for comments: the comment plus a reply helper. */
export interface CommentContext {
  comment: IncomingComment;
  /** Reply publicly to this comment (resolves the internal comment id first). */
  reply: (text: string) => Promise<unknown>;
  raw: WebhookEnvelope;
}

export interface HandleResult {
  /** HTTP status your endpoint should respond with. */
  status: number;
  /** JSON-serializable response body. */
  body: Record<string, unknown>;
}

export function encodeThreadId(conversationId: string | number): string {
  return `smartlyq:${conversationId}`;
}

export function decodeThreadId(threadId: string): string {
  return threadId.startsWith('smartlyq:') ? threadId.slice('smartlyq:'.length) : threadId;
}

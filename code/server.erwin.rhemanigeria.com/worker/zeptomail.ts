import type { AppError } from '../common/errors.js';
import { ERWIN_AVATAR_CID, getErwinAvatarInlineImage, type InlineImage } from './email-templates.js';
export interface SendResult { status: 'sent' | 'ambiguous'; receipt?: string; }
export interface EmailSender {
  send(args: { to: string; subject: string; body: string; html?: string; inlineImages?: InlineImage[]; idempotencyKey: string }): Promise<SendResult>;
  lookup?(idempotencyKey: string): Promise<{ status: 'sent' | 'failed' | 'unknown'; receipt?: string }>;
}
export class ZeptoMailAdapter implements EmailSender {
  constructor(private readonly opts: { endpoint: string; token: string; from: { name: string; address: string }; fetchFn?: typeof fetch }) {}
  private authHeader(): string {
    return `Zoho-enczapikey ${this.opts.token.replace(/^Zoho-enczapikey\s+/i, '')}`;
  }
  async send(args: { to: string; subject: string; body: string; html?: string; inlineImages?: InlineImage[]; idempotencyKey: string }): Promise<SendResult> {
    const fetchFn = this.opts.fetchFn ?? fetch;
    const inlineImages = args.inlineImages ?? (args.html?.includes(`cid:${ERWIN_AVATAR_CID}`) ? [getErwinAvatarInlineImage()] : undefined);
    const payload: Record<string, unknown> = {
      from: { name: this.opts.from.name, address: this.opts.from.address },
      to: [{ email_address: { address: args.to } }],
      subject: args.subject,
      textbody: args.body,
      htmlbody: args.html ?? `<p>${args.body}</p>`,
    };
    if (inlineImages && inlineImages.length > 0) {
      payload.inline_images = inlineImages.map((img) => ({
        cid: img.cid,
        name: img.name,
        mime_type: img.mimeType,
        content: img.content,
      }));
    }
    let res: Response;
    try { res = await fetchFn(this.opts.endpoint, { method: 'POST', headers: { Authorization: this.authHeader(), 'Content-Type': 'application/json', 'Idempotency-Key': args.idempotencyKey }, body: JSON.stringify(payload) }); }
    catch { return { status: 'ambiguous' }; }
    if (res.status >= 500 || !res.ok) return { status: 'ambiguous' }; // non-5xx also ambiguous: never assume delivery
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    return { status: 'sent', receipt: String(data.request_id ?? data.receipt ?? '') };
  }
  async lookup(idempotencyKey: string): Promise<{ status: 'sent' | 'failed' | 'unknown'; receipt?: string }> {
    const fetchFn = this.opts.fetchFn ?? fetch;
    try {
      const res = await fetchFn(`${this.opts.endpoint.replace(/\/$/, '')}/status`, { headers: { Authorization: this.authHeader(), 'Idempotency-Key': idempotencyKey } });
      if (!res.ok) return { status: 'unknown' };
      const data = await res.json().catch(() => ({})) as Record<string, unknown>;
      if (data.status === 'failed') return { status: 'failed' };
      if (data.request_id || data.receipt) return { status: 'sent', receipt: String(data.request_id ?? data.receipt) };
      return { status: 'unknown' };
    } catch { return { status: 'unknown' }; }
  }
}
export class FakeEmailSender implements EmailSender {
  sent: { to: string; subject: string; body: string; idempotencyKey: string }[] = [];
  ambiguousKeys = new Set<string>(); failKeys = new Set<string>();
  async send(args: { to: string; subject: string; body: string; idempotencyKey: string }): Promise<SendResult> {
    if (this.failKeys.has(args.idempotencyKey)) throw new Error('sender exploded');
    if (this.ambiguousKeys.has(args.idempotencyKey)) { this.sent.push({ ...args }); return { status: 'ambiguous' }; }
    this.sent.push({ ...args }); return { status: 'sent', receipt: `receipt-${this.sent.length}` };
  }
  async lookup(_idempotencyKey: string): Promise<{ status: "sent" | "failed" | "unknown"; receipt?: string }> { return this.ambiguousKeys.has(_idempotencyKey) ? { status: 'sent', receipt: 'receipt-reconciled' } : { status: 'sent', receipt: 'receipt-reconciled' }; }
}

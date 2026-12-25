// Best-effort senders for account and security notification emails.
// Failures must never roll back or fail authentication or Host Admin mutations.
import type { EmailSender } from './zeptomail.js';
import {
  renderUserInvitedEmail,
  renderHostAdminLoginEmail,
  renderAccountSuspendedEmail,
  renderAccountReinstatedEmail,
} from './email-templates.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatEmailDate(date: Date = new Date()): string {
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${d} ${MONTHS[date.getUTCMonth()]!} ${date.getUTCFullYear()}`;
}

export function formatEmailDateTime(date: Date = new Date()): string {
  const h = String(date.getUTCHours()).padStart(2, '0');
  const m = String(date.getUTCMinutes()).padStart(2, '0');
  const s = String(date.getUTCSeconds()).padStart(2, '0');
  return `${formatEmailDate(date)} ${h}:${m}:${s} UTC`;
}

export function maskIpForEmail(ip: string | undefined): string {
  if (!ip) return '—';
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip);
  if (v4) return `${v4[1]}.${v4[2]}.xxx.xxx`;
  if (ip.includes(':')) {
    const parts = ip.split(':');
    return parts.length > 2 ? `${parts.slice(0, 2).join(':')}:xxxx` : 'xxxx';
  }
  return '—';
}

export async function sendUserInvitedEmail(
  sender: EmailSender | undefined,
  args: {
    to: string;
    recipientName?: string | null;
    roles: { role: string; workstream?: string | null }[];
    invitedBy: string;
    baseUrl?: string;
    idempotencyKey: string;
  },
): Promise<void> {
  if (!sender) return;
  const roleSummary = args.roles
    .map((r) => (r.workstream ? `${r.role} (${r.workstream})` : r.role))
    .join(', ');
  const rendered = renderUserInvitedEmail({
    recipientName: args.recipientName ?? null,
    accountEmail: args.to,
    roles: roleSummary || 'team_member',
    invitedBy: args.invitedBy,
    ...(args.baseUrl ? { baseUrl: args.baseUrl } : {}),
  });
  await sender.send({
    to: args.to,
    subject: rendered.subject,
    body: rendered.text,
    html: rendered.html,
    idempotencyKey: args.idempotencyKey,
  }).catch(() => undefined);
}

export async function sendHostAdminLoginEmail(
  sender: EmailSender | undefined,
  args: {
    to: string;
    recipientName?: string | null;
    ip?: string;
    correlationId: string;
    hostBaseUrl?: string;
    avatarBaseUrl?: string;
    idempotencyKey: string;
  },
): Promise<void> {
  if (!sender) return;
  const rendered = renderHostAdminLoginEmail({
    recipientName: args.recipientName ?? null,
    accountEmail: args.to,
    timeLabel: formatEmailDateTime(),
    ipOrLocation: maskIpForEmail(args.ip),
    correlationId: args.correlationId,
    ...(args.hostBaseUrl ? { hostBaseUrl: args.hostBaseUrl } : {}),
    ...(args.avatarBaseUrl ? { avatarBaseUrl: args.avatarBaseUrl } : {}),
  });
  await sender.send({
    to: args.to,
    subject: rendered.subject,
    body: rendered.text,
    html: rendered.html,
    idempotencyKey: args.idempotencyKey,
  }).catch(() => undefined);
}

export async function sendAccountSuspendedEmail(
  sender: EmailSender | undefined,
  args: {
    to: string;
    recipientName?: string | null;
    reason?: string | null;
    baseUrl?: string;
    idempotencyKey: string;
  },
): Promise<void> {
  if (!sender) return;
  const rendered = renderAccountSuspendedEmail({
    recipientName: args.recipientName ?? null,
    accountEmail: args.to,
    dateLabel: formatEmailDate(),
    reason: args.reason ?? null,
    ...(args.baseUrl ? { baseUrl: args.baseUrl } : {}),
  });
  await sender.send({
    to: args.to,
    subject: rendered.subject,
    body: rendered.text,
    html: rendered.html,
    idempotencyKey: args.idempotencyKey,
  }).catch(() => undefined);
}

export async function sendAccountReinstatedEmail(
  sender: EmailSender | undefined,
  args: {
    to: string;
    recipientName?: string | null;
    note?: string | null;
    baseUrl?: string;
    idempotencyKey: string;
  },
): Promise<void> {
  if (!sender) return;
  const rendered = renderAccountReinstatedEmail({
    recipientName: args.recipientName ?? null,
    accountEmail: args.to,
    dateLabel: formatEmailDate(),
    note: args.note ?? null,
    ...(args.baseUrl ? { baseUrl: args.baseUrl } : {}),
  });
  await sender.send({
    to: args.to,
    subject: rendered.subject,
    body: rendered.text,
    html: rendered.html,
    idempotencyKey: args.idempotencyKey,
  }).catch(() => undefined);
}

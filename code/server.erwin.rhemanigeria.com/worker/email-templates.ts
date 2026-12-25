import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Email-client-safe HTML templates for Erwin notifications (table-based layout
// with inline styles matching DESIGN.md). All dynamic fields are HTML-escaped.

export const ERWIN_AVATAR_CID = 'erwin-avatar';

export interface InlineImage {
  cid: string;
  name: string;
  mimeType: string;
  content: string;
}

let cachedAvatarBase64: string | null = null;
export function getErwinAvatarInlineImage(): InlineImage {
  if (cachedAvatarBase64 === null) {
    const dir = dirname(fileURLToPath(import.meta.url));
    cachedAvatarBase64 = readFileSync(join(dir, 'assets', 'erwin-avatar.png')).toString('base64');
  }
  return {
    cid: ERWIN_AVATAR_CID,
    name: 'erwin-avatar.png',
    mimeType: 'image/png',
    content: cachedAvatarBase64,
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface UrgentTaskEmailInput {
  recipientName?: string | null;
  taskId: string;
  step: string;
  workstream?: string | null;
  dueDate?: string | null;
  baseUrl?: string;
}

export function renderUrgentTaskEmail(input: UrgentTaskEmailInput): { subject: string; text: string; html: string } {
  const baseUrl = (input.baseUrl ?? 'https://erwin.rhemanigeria.com').replace(/\/$/, '');
  const taskUrl = `${baseUrl}/tasks/${encodeURIComponent(input.taskId)}`;
  const avatarUrl = `cid:${ERWIN_AVATAR_CID}`;
  const greeting = input.recipientName?.trim() ? `Hello ${input.recipientName.trim()},` : 'Hello,';
  const workstream = input.workstream?.trim() || '—';
  const due = input.dueDate?.trim() || '—';

  const subject = 'Urgent: Erwin task awaiting your decision';
  const text = [
    greeting,
    '',
    'A new task in Erwin is waiting for your review and decision.',
    '',
    `Task ID: ${input.taskId}`,
    `Step: ${input.step}`,
    `Workstream: ${workstream}`,
    `Due: ${due}`,
    '',
    'Please sign in to review the details and record your decision:',
    taskUrl,
    '',
    'Thank you,',
    'Erwin — Your Vision 2040 project assistant',
  ].join('\n');

  const row = (label: string, value: string, mono = false, last = false) => `
    <tr>
      <td style="padding:12px 16px;font-family:Manrope,Arial,sans-serif;font-size:13px;color:#565F6E;${last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(label)}</td>
      <td align="right" style="padding:12px 16px;font-family:${mono ? "'Red Hat Mono',ui-monospace,Menlo,monospace" : 'Manrope,Arial,sans-serif'};font-size:13px;font-weight:${mono ? '500' : '600'};color:#1A1C1E;${last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(value)}</td>
    </tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;color:#1A1C1E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #C4C6CF;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#001F3F;padding:18px 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${escapeHtml(avatarUrl)}" alt="Erwin" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:9999px;border:1px solid rgba(255,255,255,0.28);object-fit:cover;" />
                  </td>
                  <td style="vertical-align:middle;font-family:'Adobe Garamond Pro',Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.055em;color:#FFFFFF;line-height:1;">
                    Erwin
                  </td>
                </tr>
              </table>
            </td>
            <td align="right" style="vertical-align:middle;font-family:Manrope,Arial,sans-serif;font-size:12px;color:#E2E8F0;white-space:nowrap;">
              Vision 2040 &middot; Task Decision
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#FEF3C7;color:#92400E;font-size:12px;font-weight:600;margin-bottom:14px;">
          Urgent &middot; Awaiting your decision
        </div>
        <h1 style="margin:0 0 12px 0;font-family:Manrope,Arial,sans-serif;font-size:22px;font-weight:600;line-height:1.3;color:#1A1C1E;">
          Erwin task awaiting your decision
        </h1>
        <p style="margin:0 0 4px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.55;color:#43474E;">A new task in Erwin is waiting for your review and decision.</p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #C4C6CF;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:22px;">
          ${row('Task ID', input.taskId, true, false)}
          ${row('Step', input.step, false, false)}
          ${row('Workstream', workstream, false, false)}
          ${row('Due', due, false, true)}
        </table>

        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#43474E;">Please sign in to review the details and record your decision:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
          <tr>
            <td style="background-color:#001F3F;border-radius:6px;">
              <a href="${escapeHtml(taskUrl)}" style="display:inline-block;padding:12px 22px;font-family:Manrope,Arial,sans-serif;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                Open task in Erwin
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#565F6E;">
          Or copy link: <span style="font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;color:#1A1C1E;">${escapeHtml(taskUrl)}</span>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#F4F3F6;border-top:1px solid #E3E4E8;font-size:12px;color:#565F6E;">
        Thank you, <strong style="color:#1A1C1E;">Erwin</strong> &mdash; Your Vision 2040 project assistant
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export interface DigestTaskItem {
  id: string;
  step: string;
  workstream?: string | null;
  dueDate?: string | null;
  dueAtIso?: string | null;
  overdue?: boolean;
}

export interface DailyDigestEmailInput {
  recipientName?: string | null;
  dateLabel: string;
  tasks: DigestTaskItem[];
  maxItems?: number;
  baseUrl?: string;
}

export function renderDailyDigestEmail(input: DailyDigestEmailInput): { subject: string; text: string; html: string } {
  const baseUrl = (input.baseUrl ?? 'https://erwin.rhemanigeria.com').replace(/\/$/, '');
  const tasksUrl = `${baseUrl}/tasks`;
  const avatarUrl = `cid:${ERWIN_AVATAR_CID}`;
  const greeting = input.recipientName?.trim() ? `Hello ${input.recipientName.trim()},` : 'Hello,';
  const maxItems = input.maxItems ?? 10;

  const sorted = [...input.tasks].sort((a, b) => {
    if (Boolean(a.overdue) !== Boolean(b.overdue)) return a.overdue ? -1 : 1;
    const ta = a.dueAtIso ? Date.parse(a.dueAtIso) : Number.POSITIVE_INFINITY;
    const tb = b.dueAtIso ? Date.parse(b.dueAtIso) : Number.POSITIVE_INFINITY;
    return ta - tb;
  });

  const totalCount = sorted.length;
  const overdueCount = sorted.filter((t) => t.overdue).length;
  const shown = sorted.slice(0, maxItems);
  const remaining = Math.max(0, totalCount - shown.length);

  const plural = totalCount === 1 ? 'task' : 'tasks';
  const subject = `Erwin daily digest — ${totalCount} ${plural} awaiting your action`;
  const summaryLine = overdueCount > 0
    ? `You have ${totalCount} outstanding ${plural} waiting in Erwin as of ${input.dateLabel} (${overdueCount} overdue):`
    : `You have ${totalCount} outstanding ${plural} waiting in Erwin as of ${input.dateLabel}:`;

  const text = [
    greeting,
    '',
    summaryLine,
    '',
    ...shown.map((t) => `- ${t.id} — ${t.step}${t.workstream ? ` · ${t.workstream}` : ''}${t.dueDate ? ` · ${t.overdue ? `Overdue (${t.dueDate})` : `Due ${t.dueDate}`}` : ''}`),
    ...(remaining > 0 ? [`+ ${remaining} more open ${remaining === 1 ? 'task' : 'tasks'} — view all in Erwin`] : []),
    '',
    'Please sign in to review and act on your open tasks:',
    tasksUrl,
    '',
    'Thank you,',
    'Erwin — Your Vision 2040 project assistant',
  ].join('\n');

  const taskRows = shown.map((t, idx) => {
    const isLast = idx === shown.length - 1 && remaining === 0;
    const badgeBg = t.overdue ? '#FFDAD6' : '#F4F3F6';
    const badgeFg = t.overdue ? '#93000A' : '#1A1C1E';
    const badgeBorder = t.overdue ? '#F5B5B0' : '#C4C6CF';
    const badgeText = t.dueDate
      ? (t.overdue ? `Overdue · ${t.dueDate}` : `Due ${t.dueDate}`)
      : (t.overdue ? 'Overdue' : 'Open');
    return `
      <tr>
        <td style="padding:12px 16px;vertical-align:middle;${isLast ? '' : 'border-bottom:1px solid #E3E4E8;'}">
          <div style="font-family:Manrope,Arial,sans-serif;font-size:13px;color:#1A1C1E;line-height:1.4;">
            <span style="font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;font-size:12px;">${escapeHtml(t.id)}</span>
            &mdash; <strong>${escapeHtml(t.step)}</strong>
          </div>
          ${t.workstream ? `<div style="font-family:Manrope,Arial,sans-serif;font-size:12px;color:#565F6E;margin-top:2px;">${escapeHtml(t.workstream)}</div>` : ''}
        </td>
        <td align="right" style="padding:12px 16px;vertical-align:middle;white-space:nowrap;${isLast ? '' : 'border-bottom:1px solid #E3E4E8;'}">
          <span style="display:inline-block;padding:3px 9px;border-radius:6px;border:1px solid ${badgeBorder};background-color:${badgeBg};color:${badgeFg};font-family:Manrope,Arial,sans-serif;font-size:11px;font-weight:600;">
            ${escapeHtml(badgeText)}
          </span>
        </td>
      </tr>`;
  }).join('');

  const overflowRow = remaining > 0 ? `
    <tr>
      <td colspan="2" align="center" style="padding:11px 16px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;font-size:12px;font-weight:600;color:#001F3F;">
        + ${remaining} more open ${remaining === 1 ? 'task' : 'tasks'} &mdash; <a href="${escapeHtml(tasksUrl)}" style="color:#001F3F;text-decoration:underline;">view all in Erwin</a>
      </td>
    </tr>` : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;color:#1A1C1E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #C4C6CF;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#001F3F;padding:18px 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${escapeHtml(avatarUrl)}" alt="Erwin" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:9999px;border:1px solid rgba(255,255,255,0.28);object-fit:cover;" />
                  </td>
                  <td style="vertical-align:middle;font-family:'Adobe Garamond Pro',Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.055em;color:#FFFFFF;line-height:1;">
                    Erwin
                  </td>
                </tr>
              </table>
            </td>
            <td align="right" style="vertical-align:middle;font-family:Manrope,Arial,sans-serif;font-size:12px;color:#E2E8F0;white-space:nowrap;">
              Vision 2040 &middot; Daily Digest
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#D7E0F2;color:#131C29;font-size:12px;font-weight:600;margin-bottom:14px;">
          Daily digest &middot; ${escapeHtml(input.dateLabel)}
        </div>
        <h1 style="margin:0 0 12px 0;font-family:Manrope,Arial,sans-serif;font-size:22px;font-weight:600;line-height:1.3;color:#1A1C1E;">
          ${totalCount} ${plural} awaiting your action
        </h1>
        <p style="margin:0 0 4px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(summaryLine)}</p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #C4C6CF;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:22px;">
          ${taskRows}
          ${overflowRow}
        </table>

        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#43474E;">Please sign in to review and act on your open tasks:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
          <tr>
            <td style="background-color:#001F3F;border-radius:6px;">
              <a href="${escapeHtml(tasksUrl)}" style="display:inline-block;padding:12px 22px;font-family:Manrope,Arial,sans-serif;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                Open my tasks in Erwin
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#565F6E;">
          Or copy link: <span style="font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;color:#1A1C1E;">${escapeHtml(tasksUrl)}</span>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#F4F3F6;border-top:1px solid #E3E4E8;font-size:12px;color:#565F6E;">
        Thank you, <strong style="color:#1A1C1E;">Erwin</strong> &mdash; Your Vision 2040 project assistant
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export interface OverdueEscalationEmailInput {
  recipientName?: string | null;
  taskId: string;
  step: string;
  workstream?: string | null;
  assigneeName?: string | null;
  dueDate?: string | null;
  baseUrl?: string;
}

export function renderOverdueEscalationEmail(input: OverdueEscalationEmailInput): { subject: string; text: string; html: string } {
  const baseUrl = (input.baseUrl ?? 'https://erwin.rhemanigeria.com').replace(/\/$/, '');
  const taskUrl = `${baseUrl}/tasks/${encodeURIComponent(input.taskId)}`;
  const avatarUrl = `cid:${ERWIN_AVATAR_CID}`;
  const greeting = input.recipientName?.trim() ? `Hello ${input.recipientName.trim()},` : 'Hello,';
  const workstream = input.workstream?.trim() || '—';
  const assignee = input.assigneeName?.trim() || '—';
  const due = input.dueDate?.trim() ? `${input.dueDate.trim()} (Overdue)` : 'Overdue';

  const subject = 'Overdue escalation: Erwin task past its due date';
  const text = [
    greeting,
    '',
    'An open task in Erwin has passed its due date and is being escalated to you for follow-up.',
    '',
    `Task ID: ${input.taskId}`,
    `Step: ${input.step}`,
    `Workstream: ${workstream}`,
    `Assignee: ${assignee}`,
    `Due: ${due}`,
    '',
    'Please sign in to review the task status and follow up with the assignee:',
    taskUrl,
    '',
    'Thank you,',
    'Erwin — Your Vision 2040 project assistant',
  ].join('\n');

  const row = (label: string, value: string, opts: { mono?: boolean; danger?: boolean; last?: boolean } = {}) => `
    <tr>
      <td style="padding:12px 16px;font-family:Manrope,Arial,sans-serif;font-size:13px;color:#565F6E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(label)}</td>
      <td align="right" style="padding:12px 16px;font-family:${opts.mono ? "'Red Hat Mono',ui-monospace,Menlo,monospace" : 'Manrope,Arial,sans-serif'};font-size:13px;font-weight:${opts.mono ? '500' : '600'};color:${opts.danger ? '#93000A' : '#1A1C1E'};${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(value)}</td>
    </tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;color:#1A1C1E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #C4C6CF;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#001F3F;padding:18px 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${escapeHtml(avatarUrl)}" alt="Erwin" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:9999px;border:1px solid rgba(255,255,255,0.28);object-fit:cover;" />
                  </td>
                  <td style="vertical-align:middle;font-family:'Adobe Garamond Pro',Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.055em;color:#FFFFFF;line-height:1;">
                    Erwin
                  </td>
                </tr>
              </table>
            </td>
            <td align="right" style="vertical-align:middle;font-family:Manrope,Arial,sans-serif;font-size:12px;color:#E2E8F0;white-space:nowrap;">
              Vision 2040 &middot; Overdue Escalation
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#FFDAD6;color:#93000A;font-size:12px;font-weight:600;margin-bottom:14px;">
          Overdue escalation &middot; Past due date
        </div>
        <h1 style="margin:0 0 12px 0;font-family:Manrope,Arial,sans-serif;font-size:22px;font-weight:600;line-height:1.3;color:#1A1C1E;">
          Erwin task past its due date
        </h1>
        <p style="margin:0 0 4px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.55;color:#43474E;">An open task in Erwin has passed its due date and is being escalated to you for follow-up.</p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #C4C6CF;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:22px;">
          ${row('Task ID', input.taskId, { mono: true })}
          ${row('Step', input.step)}
          ${row('Workstream', workstream)}
          ${row('Assignee', assignee)}
          ${row('Due', due, { danger: true, last: true })}
        </table>

        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#43474E;">Please sign in to review the task status and follow up with the assignee:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
          <tr>
            <td style="background-color:#001F3F;border-radius:6px;">
              <a href="${escapeHtml(taskUrl)}" style="display:inline-block;padding:12px 22px;font-family:Manrope,Arial,sans-serif;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                Open task in Erwin
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#565F6E;">
          Or copy link: <span style="font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;color:#1A1C1E;">${escapeHtml(taskUrl)}</span>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#F4F3F6;border-top:1px solid #E3E4E8;font-size:12px;color:#565F6E;">
        Thank you, <strong style="color:#1A1C1E;">Erwin</strong> &mdash; Your Vision 2040 project assistant
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export interface UserInvitedEmailInput {
  recipientName?: string | null;
  accountEmail: string;
  roles: string;
  invitedBy: string;
  baseUrl?: string;
}

export function renderUserInvitedEmail(input: UserInvitedEmailInput): { subject: string; text: string; html: string } {
  const baseUrl = (input.baseUrl ?? 'https://erwin.rhemanigeria.com').replace(/\/$/, '');
  const loginUrl = `${baseUrl}/login`;
  const avatarUrl = `cid:${ERWIN_AVATAR_CID}`;
  const greeting = input.recipientName?.trim() ? `Hello ${input.recipientName.trim()},` : 'Hello,';

  const subject = "You've been invited to Erwin";
  const text = [
    greeting,
    '',
    "You have been invited to join Erwin, Rhema Nigeria's Vision 2040 project assistant.",
    '',
    `Account: ${input.accountEmail}`,
    `Role(s): ${input.roles}`,
    `Invited by: ${input.invitedBy}`,
    '',
    'Please sign in with your Google account to activate your access:',
    loginUrl,
    '',
    'Thank you,',
    'Erwin — Your Vision 2040 project assistant',
  ].join('\n');

  const row = (label: string, value: string, opts: { mono?: boolean; last?: boolean } = {}) => `
    <tr>
      <td style="padding:12px 16px;font-family:Manrope,Arial,sans-serif;font-size:13px;color:#565F6E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(label)}</td>
      <td align="right" style="padding:12px 16px;font-family:${opts.mono ? "'Red Hat Mono',ui-monospace,Menlo,monospace" : 'Manrope,Arial,sans-serif'};font-size:13px;font-weight:${opts.mono ? '500' : '600'};color:#1A1C1E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(value)}</td>
    </tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;color:#1A1C1E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #C4C6CF;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#001F3F;padding:18px 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${escapeHtml(avatarUrl)}" alt="Erwin" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:9999px;border:1px solid rgba(255,255,255,0.28);object-fit:cover;" />
                  </td>
                  <td style="vertical-align:middle;font-family:'Adobe Garamond Pro',Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.055em;color:#FFFFFF;line-height:1;">
                    Erwin
                  </td>
                </tr>
              </table>
            </td>
            <td align="right" style="vertical-align:middle;font-family:Manrope,Arial,sans-serif;font-size:12px;color:#E2E8F0;white-space:nowrap;">
              Vision 2040 &middot; Invitation
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#DCFCE7;color:#166534;font-size:12px;font-weight:600;margin-bottom:14px;">
          Workspace invitation &middot; Ready to activate
        </div>
        <h1 style="margin:0 0 12px 0;font-family:Manrope,Arial,sans-serif;font-size:22px;font-weight:600;line-height:1.3;color:#1A1C1E;">
          You&apos;ve been invited to Erwin
        </h1>
        <p style="margin:0 0 4px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.55;color:#43474E;">You have been invited to join Erwin, Rhema Nigeria&apos;s Vision 2040 project assistant.</p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #C4C6CF;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:22px;">
          ${row('Account', input.accountEmail, { mono: true })}
          ${row('Role(s)', input.roles)}
          ${row('Invited by', input.invitedBy, { last: true })}
        </table>

        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#43474E;">Please sign in with your Google account to activate your access:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
          <tr>
            <td style="background-color:#001F3F;border-radius:6px;">
              <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:12px 22px;font-family:Manrope,Arial,sans-serif;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                Sign in to Erwin
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#565F6E;">
          Or copy link: <span style="font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;color:#1A1C1E;">${escapeHtml(loginUrl)}</span>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#F4F3F6;border-top:1px solid #E3E4E8;font-size:12px;color:#565F6E;">
        Thank you, <strong style="color:#1A1C1E;">Erwin</strong> &mdash; Your Vision 2040 project assistant
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export interface HostAdminLoginEmailInput {
  recipientName?: string | null;
  accountEmail: string;
  timeLabel: string;
  ipOrLocation?: string | null;
  correlationId: string;
  hostBaseUrl?: string;
  avatarBaseUrl?: string;
}

export function renderHostAdminLoginEmail(input: HostAdminLoginEmailInput): { subject: string; text: string; html: string } {
  const hostBaseUrl = (input.hostBaseUrl ?? 'https://host.erwin.rhemanigeria.com').replace(/\/$/, '');
  const avatarBaseUrl = (input.avatarBaseUrl ?? 'https://erwin.rhemanigeria.com').replace(/\/$/, '');
  const auditUrl = `${hostBaseUrl}/audit`;
  const avatarUrl = `cid:${ERWIN_AVATAR_CID}`;
  const greeting = input.recipientName?.trim() ? `Hello ${input.recipientName.trim()},` : 'Hello,';
  const location = input.ipOrLocation?.trim() || '—';

  const subject = 'Security alert: New Erwin Host Admin sign-in';
  const text = [
    greeting,
    '',
    'A new sign-in to Erwin Host was recorded for your administrator account.',
    '',
    `Account: ${input.accountEmail}`,
    `Time: ${input.timeLabel}`,
    `Location / IP: ${location}`,
    `Correlation ID: ${input.correlationId}`,
    '',
    'If this was you, no action is needed. If you do not recognise this sign-in, please contact your administrator immediately and review the audit log:',
    auditUrl,
    '',
    'Thank you,',
    'Erwin — Your Vision 2040 project assistant',
  ].join('\n');

  const row = (label: string, value: string, opts: { mono?: boolean; last?: boolean } = {}) => `
    <tr>
      <td style="padding:12px 16px;font-family:Manrope,Arial,sans-serif;font-size:13px;color:#565F6E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(label)}</td>
      <td align="right" style="padding:12px 16px;font-family:${opts.mono ? "'Red Hat Mono',ui-monospace,Menlo,monospace" : 'Manrope,Arial,sans-serif'};font-size:13px;font-weight:${opts.mono ? '500' : '600'};color:#1A1C1E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(value)}</td>
    </tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;color:#1A1C1E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #C4C6CF;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#001F3F;padding:18px 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${escapeHtml(avatarUrl)}" alt="Erwin" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:9999px;border:1px solid rgba(255,255,255,0.28);object-fit:cover;" />
                  </td>
                  <td style="vertical-align:middle;font-family:'Adobe Garamond Pro',Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.055em;color:#FFFFFF;line-height:1;">
                    Erwin
                  </td>
                  <td style="padding-left:10px;vertical-align:middle;">
                    <span style="display:inline-block;padding:4px 8px;border-radius:5px;border:1px solid rgba(255,255,255,0.26);background-color:rgba(255,255,255,0.08);font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;font-size:10px;font-weight:600;letter-spacing:0.06em;color:#FFFFFF;">
                      DEVOPS
                    </span>
                  </td>
                </tr>
              </table>
            </td>
            <td align="right" style="vertical-align:middle;font-family:Manrope,Arial,sans-serif;font-size:12px;color:#E2E8F0;white-space:nowrap;">
              Security Alert
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#FFDAD6;color:#93000A;font-size:12px;font-weight:600;margin-bottom:14px;">
          Security alert &middot; Host Admin sign-in
        </div>
        <h1 style="margin:0 0 12px 0;font-family:Manrope,Arial,sans-serif;font-size:22px;font-weight:600;line-height:1.3;color:#1A1C1E;">
          New Erwin Host Admin sign-in
        </h1>
        <p style="margin:0 0 4px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.55;color:#43474E;">A new sign-in to Erwin Host was recorded for your administrator account.</p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #C4C6CF;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:22px;">
          ${row('Account', input.accountEmail, { mono: true })}
          ${row('Time', input.timeLabel, { mono: true })}
          ${row('Location / IP', location, { mono: true })}
          ${row('Correlation ID', input.correlationId, { mono: true, last: true })}
        </table>

        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#43474E;">If this was you, no action is needed. If you do not recognise this sign-in, please contact your administrator immediately and review the audit log:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
          <tr>
            <td style="background-color:#001F3F;border-radius:6px;">
              <a href="${escapeHtml(auditUrl)}" style="display:inline-block;padding:12px 22px;font-family:Manrope,Arial,sans-serif;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                Open Audit Log
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#565F6E;">
          Or copy link: <span style="font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;color:#1A1C1E;">${escapeHtml(auditUrl)}</span>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#F4F3F6;border-top:1px solid #E3E4E8;font-size:12px;color:#565F6E;">
        Thank you, <strong style="color:#1A1C1E;">Erwin</strong> &mdash; Your Vision 2040 project assistant
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export interface AccountSuspendedEmailInput {
  recipientName?: string | null;
  accountEmail: string;
  dateLabel: string;
  reason?: string | null;
  baseUrl?: string;
}

export function renderAccountSuspendedEmail(input: AccountSuspendedEmailInput): { subject: string; text: string; html: string } {
  const baseUrl = (input.baseUrl ?? 'https://erwin.rhemanigeria.com').replace(/\/$/, '');
  const avatarUrl = `cid:${ERWIN_AVATAR_CID}`;
  const greeting = input.recipientName?.trim() ? `Hello ${input.recipientName.trim()},` : 'Hello,';
  const reason = input.reason?.trim() || '—';

  const subject = 'Your Erwin access has been suspended';
  const text = [
    greeting,
    '',
    'Your access to Erwin has been suspended and all active sessions have been signed out.',
    '',
    `Account: ${input.accountEmail}`,
    `Date: ${input.dateLabel}`,
    `Reason: ${reason}`,
    '',
    'If you believe this is a mistake or need further information, please contact your administrator.',
    '',
    'Thank you,',
    'Erwin — Your Vision 2040 project assistant',
  ].join('\n');

  const row = (label: string, value: string, opts: { mono?: boolean; last?: boolean } = {}) => `
    <tr>
      <td style="padding:12px 16px;font-family:Manrope,Arial,sans-serif;font-size:13px;color:#565F6E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(label)}</td>
      <td align="right" style="padding:12px 16px;font-family:${opts.mono ? "'Red Hat Mono',ui-monospace,Menlo,monospace" : 'Manrope,Arial,sans-serif'};font-size:13px;font-weight:${opts.mono ? '500' : '600'};color:#1A1C1E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(value)}</td>
    </tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;color:#1A1C1E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #C4C6CF;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#001F3F;padding:18px 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${escapeHtml(avatarUrl)}" alt="Erwin" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:9999px;border:1px solid rgba(255,255,255,0.28);object-fit:cover;" />
                  </td>
                  <td style="vertical-align:middle;font-family:'Adobe Garamond Pro',Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.055em;color:#FFFFFF;line-height:1;">
                    Erwin
                  </td>
                </tr>
              </table>
            </td>
            <td align="right" style="vertical-align:middle;font-family:Manrope,Arial,sans-serif;font-size:12px;color:#E2E8F0;white-space:nowrap;">
              Vision 2040 &middot; Account Notice
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#FFDAD6;color:#93000A;font-size:12px;font-weight:600;margin-bottom:14px;">
          Access suspended &middot; Sessions signed out
        </div>
        <h1 style="margin:0 0 12px 0;font-family:Manrope,Arial,sans-serif;font-size:22px;font-weight:600;line-height:1.3;color:#1A1C1E;">
          Your Erwin access has been suspended
        </h1>
        <p style="margin:0 0 4px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.55;color:#43474E;">Your access to Erwin has been suspended and all active sessions have been signed out.</p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #C4C6CF;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:22px;">
          ${row('Account', input.accountEmail, { mono: true })}
          ${row('Date', input.dateLabel)}
          ${row('Reason', reason, { last: true })}
        </table>

        <p style="margin:0;font-size:14px;line-height:1.55;color:#43474E;">If you believe this is a mistake or need further information, please contact your administrator.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#F4F3F6;border-top:1px solid #E3E4E8;font-size:12px;color:#565F6E;">
        Thank you, <strong style="color:#1A1C1E;">Erwin</strong> &mdash; Your Vision 2040 project assistant
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export interface AccountReinstatedEmailInput {
  recipientName?: string | null;
  accountEmail: string;
  dateLabel: string;
  note?: string | null;
  baseUrl?: string;
}

export function renderAccountReinstatedEmail(input: AccountReinstatedEmailInput): { subject: string; text: string; html: string } {
  const baseUrl = (input.baseUrl ?? 'https://erwin.rhemanigeria.com').replace(/\/$/, '');
  const loginUrl = `${baseUrl}/login`;
  const avatarUrl = `cid:${ERWIN_AVATAR_CID}`;
  const greeting = input.recipientName?.trim() ? `Hello ${input.recipientName.trim()},` : 'Hello,';
  const note = input.note?.trim() || '—';

  const subject = 'Your Erwin access has been reinstated';
  const text = [
    greeting,
    '',
    'Your access to Erwin has been reinstated and you can sign in again.',
    '',
    `Account: ${input.accountEmail}`,
    `Date: ${input.dateLabel}`,
    `Note: ${note}`,
    '',
    'Sign in with your Google account to continue:',
    loginUrl,
    '',
    'Thank you,',
    'Erwin — Your Vision 2040 project assistant',
  ].join('\n');

  const row = (label: string, value: string, opts: { mono?: boolean; last?: boolean } = {}) => `
    <tr>
      <td style="padding:12px 16px;font-family:Manrope,Arial,sans-serif;font-size:13px;color:#565F6E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(label)}</td>
      <td align="right" style="padding:12px 16px;font-family:${opts.mono ? "'Red Hat Mono',ui-monospace,Menlo,monospace" : 'Manrope,Arial,sans-serif'};font-size:13px;font-weight:${opts.mono ? '500' : '600'};color:#1A1C1E;${opts.last ? '' : 'border-bottom:1px solid #E3E4E8;'}">${escapeHtml(value)}</td>
    </tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF9FC;font-family:Manrope,Arial,sans-serif;color:#1A1C1E;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #C4C6CF;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background-color:#001F3F;padding:18px 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${escapeHtml(avatarUrl)}" alt="Erwin" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:9999px;border:1px solid rgba(255,255,255,0.28);object-fit:cover;" />
                  </td>
                  <td style="vertical-align:middle;font-family:'Adobe Garamond Pro',Georgia,serif;font-size:24px;font-weight:400;letter-spacing:0.055em;color:#FFFFFF;line-height:1;">
                    Erwin
                  </td>
                </tr>
              </table>
            </td>
            <td align="right" style="vertical-align:middle;font-family:Manrope,Arial,sans-serif;font-size:12px;color:#E2E8F0;white-space:nowrap;">
              Vision 2040 &middot; Account Notice
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#DCFCE7;color:#166534;font-size:12px;font-weight:600;margin-bottom:14px;">
          Access reinstated &middot; Active
        </div>
        <h1 style="margin:0 0 12px 0;font-family:Manrope,Arial,sans-serif;font-size:22px;font-weight:600;line-height:1.3;color:#1A1C1E;">
          Your Erwin access has been reinstated
        </h1>
        <p style="margin:0 0 4px 0;font-size:14px;line-height:1.55;color:#43474E;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.55;color:#43474E;">Your access to Erwin has been reinstated and you can sign in again.</p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #C4C6CF;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:22px;">
          ${row('Account', input.accountEmail, { mono: true })}
          ${row('Date', input.dateLabel)}
          ${row('Note', note, { last: true })}
        </table>

        <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#43474E;">Sign in with your Google account to continue:</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
          <tr>
            <td style="background-color:#001F3F;border-radius:6px;">
              <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:12px 22px;font-family:Manrope,Arial,sans-serif;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                Sign in to Erwin
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#565F6E;">
          Or copy link: <span style="font-family:'Red Hat Mono',ui-monospace,Menlo,monospace;color:#1A1C1E;">${escapeHtml(loginUrl)}</span>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 28px;background-color:#F4F3F6;border-top:1px solid #E3E4E8;font-size:12px;color:#565F6E;">
        Thank you, <strong style="color:#1A1C1E;">Erwin</strong> &mdash; Your Vision 2040 project assistant
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

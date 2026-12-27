// Host-admin payload redaction. Builds on common/audit redactValue and
// strips additional host-sensitive keys. Never return secrets, tokens,
// prompts, passages or provider payloads to host clients.
import { redactValue, normaliseKey, isRedactedKey } from '../common/audit.js';

const EXTRA_REDACTED_KEYS = new Set(['csrftoken', 'sessionid', 'apikey', 'authorization', 'prompt', 'content', 'passage', 'raw', 'providerpayload', 'providerresponse', 'providerrequest']);

export function redactHostPayload(value: unknown): unknown {
  const redacted = redactValue(value);
  return stripExtra(redacted);
}

function stripExtra(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripExtra);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const norm = normaliseKey(k);
      if (EXTRA_REDACTED_KEYS.has(norm) || isRedactedKey(k)) {
        out[k] = '[redacted]';
      } else {
        out[k] = stripExtra(v);
      }
    }
    return out;
  }
  return value;
}

export const PUBLIC_FEATURE_KEYS = [
  'conversations_enabled', 'sse_realtime', 'streaming_responses', 'decision_drafts',
  'tasks_approvals', 'knowledge_capture', 'byom', 'web_search', 'notifications_email', 'pdf_ocr', 'maintenance_mode',
] as const;

export function isPublicFeatureKey(key: string): boolean {
  return (PUBLIC_FEATURE_KEYS as readonly string[]).includes(key);
}

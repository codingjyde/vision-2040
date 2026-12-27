import type { Citation } from '../api/client';
import { sourceUrl } from '../api/client';

export function statusClass(status: string | null): string {
  if (status === 'Approved' || status === 'Released') return 'approved';
  if (status === 'Proposed' || status === 'Draft') return 'proposed';
  if (status === 'Blocked') return 'blocked';
  return 'neutral';
}

export function CitationChip({ citation, index, onOpen }: { citation: Citation; index?: number; onOpen?: (citation: Citation) => void }) {
  const label = `${index !== undefined ? `[${index}] ` : ''}${citation.title}${citation.version ? ` · v${citation.version}` : ''}`;
  return (
    <span className="citation-chip">
      <span className={`status ${statusClass(citation.status)}`}>{citation.status ?? 'Status unknown'}</span>
      {onOpen ? (
        <button
          type="button"
          className="citation-chip-btn"
          aria-label={`Source: ${citation.title}${citation.version ? `, version ${citation.version}` : ''}`}
          onClick={() => onOpen(citation)}
        >
          {label}
        </button>
      ) : (
        <a href={sourceUrl(citation)} aria-label={`Source: ${citation.title}${citation.version ? `, version ${citation.version}` : ''}`}>
          {label}
        </a>
      )}
    </span>
  );
}

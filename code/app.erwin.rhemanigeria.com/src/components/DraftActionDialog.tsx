import { useEffect, useRef, useState } from 'react';
import type { ApiClient } from '../api/client';
import { ApiError } from '../api/client';
import { navigate } from '../router';

type Props = {
  open: boolean;
  conversationId: string;
  requestId: string;
  initialTitle: string;
  initialContent: string;
  api: Pick<ApiClient, 'createDecisionDraft'>;
  onClose: () => void;
  onCreated?: (info: { draftId: string; taskId: string | null; status: string }) => void;
};

const WORKSTREAMS = ['WS01', 'WS02', 'WS03', 'WS04', 'WS05', 'WS06', 'WS07', 'WS08', 'WS09'];
const DOCUMENT_TYPES = ['decision-record', 'policy', 'framework', 'sop', 'meeting-paper'];

export function DraftActionDialog({
  open,
  conversationId,
  requestId,
  initialTitle,
  initialContent,
  api,
  onClose,
  onCreated,
}: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [workstream, setWorkstream] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [content, setContent] = useState(initialContent);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<{ draftId: string; taskId: string | null; status: string } | null>(null);
  const idempotencyKeyRef = useRef<string>('');

  useEffect(() => {
    if (!open) return;
    setTitle(initialTitle);
    setWorkstream('');
    setDocumentType('');
    setContent(initialContent);
    setError(null);
    setSubmitting(false);
    setCreated(null);
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [open, requestId, initialTitle, initialContent]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (!idempotencyKeyRef.current) idempotencyKeyRef.current = crypto.randomUUID();
      const result = await api.createDecisionDraft(conversationId, {
        requestId,
        workstream,
        documentType,
        title: title.trim(),
        content: content.trim(),
        idempotencyKey: idempotencyKeyRef.current,
      });
      const info = {
        draftId: result.draft.id,
        taskId: result.taskId ?? null,
        status: result.status,
      };
      idempotencyKeyRef.current = '';
      setCreated(info);
      onCreated?.(info);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.message) {
        setError(err.message);
      } else if (err instanceof Error && err.message) {
        setError(err.message);
      } else {
        setError('Draft could not be created. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="draft-modal-backdrop">
      <div
        className="draft-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-dialog-title"
      >
        <div className="draft-modal-head">
          <h2 id="draft-dialog-title">Create Decision Draft</h2>
          <button type="button" onClick={onClose} aria-label="Close dialog">
            Close
          </button>
        </div>

        {created ? (
          <div>
            <p>Draft created. Status: {created.status}</p>
            <p>Draft ID: {created.draftId}</p>
            {created.taskId && <p>Task ID: {created.taskId}</p>}
            <div className="draft-modal-actions">
              <button
                type="button"
                onClick={() => {
                  const target = created.taskId ? `/tasks/${encodeURIComponent(created.taskId)}` : '/tasks';
                  onClose();
                  navigate(target);
                }}
              >
                {created.taskId ? 'Open Task' : 'Open Tasks'}
              </button>
              <button type="button" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <form className="draft-modal-form" onSubmit={handleSubmit}>
            {error && (
              <p role="alert">{error}</p>
            )}
            <div>
              <label htmlFor="draft-title">Title</label>
              <input
                id="draft-title"
                type="text"
                required
                maxLength={140}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="draft-modal-row">
              <div>
                <label htmlFor="draft-workstream">Workstream</label>
                <select
                  id="draft-workstream"
                  required
                  value={workstream}
                  onChange={(event) => setWorkstream(event.target.value)}
                >
                  <option value="">Select workstream…</option>
                  {WORKSTREAMS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="draft-document-type">Document type</label>
                <select
                  id="draft-document-type"
                  required
                  value={documentType}
                  onChange={(event) => setDocumentType(event.target.value)}
                >
                  <option value="">Select document type…</option>
                  {DOCUMENT_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="draft-content">Content</label>
              <textarea
                id="draft-content"
                required
                rows={6}
                value={content}
                onChange={(event) => setContent(event.target.value)}
              />
            </div>
            <div className="draft-modal-actions">
              <button type="submit" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create draft'}
              </button>
              <button type="button" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import type { Citation, SourcePreview, ApiClient } from '../api/client';
import { ApiError, sourceUrl } from '../api/client';
import { statusClass } from './CitationChip';

type Props = {
  citation: Citation | null;
  api: Pick<ApiClient, 'getSource'>;
  onClose: () => void;
};

export function SourcePreviewDrawer({ citation, api, onClose }: Props) {
  const [data, setData] = useState<SourcePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!citation) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);

    api
      .getSource(citation)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
          setError('Source is not available or your access has been revoked.');
        } else if (err instanceof ApiError && err.message) {
          setError(err.message);
        } else if (err instanceof Error && err.message) {
          setError(err.message);
        } else {
          setError('Source could not be loaded. Please try again.');
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [citation, api]);

  useEffect(() => {
    if (!citation) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [citation, onClose]);

  if (!citation) {
    return null;
  }

  return (
    <aside className="source-drawer" role="complementary" aria-label="Source preview">
      <div className="source-drawer-head">
        <h2>Source preview</h2>
        <button type="button" className="source-drawer-close" onClick={onClose} aria-label="Close source preview">
          Close
        </button>
      </div>
      <div className="source-drawer-body">
        {loading && <p>Loading source…</p>}
        {!loading && error && (
          <p role="alert">{error}</p>
        )}
        {!loading && !error && data && (
          <div>
            <h3>{data.title}</h3>
            <div className="source-drawer-meta">
              <span className={statusClass(data.status)}>{data.status}</span>
              {data.historical && <span className="source-drawer-badge">Historical version</span>}
              {data.version && <span>Version: {data.version}</span>}
              {data.path && <span>Path: {data.path}</span>}
              {data.locator && <span>Locator: {data.locator}</span>}
              <a href={sourceUrl(citation)} target="_blank" rel="noreferrer noopener">
                Open source
              </a>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

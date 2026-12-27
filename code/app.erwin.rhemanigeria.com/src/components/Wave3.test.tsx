import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Markdown } from './Markdown';
import { SourcePreviewDrawer } from './SourcePreviewDrawer';
import { DraftActionDialog } from './DraftActionDialog';
import { ApiError } from '../api/client';

describe('Wave 3 components', () => {
  it('renders inline [1] citation marker as clickable button when citation exists', () => {
    const onSelect = vi.fn();
    const citations = [{ documentId: 'doc-1', title: 'Vision Charter', status: 'Approved', version: '1.2.0', locator: 'p.1' }];
    render(<Markdown text="Confirmed target [1] and unmatched [2]." citations={citations} onSelectCitation={onSelect} />);
    const btn = screen.getByRole('button', { name: /Citation 1: Vision Charter/i });
    fireEvent.click(btn);
    expect(onSelect).toHaveBeenCalledWith(citations[0], 1);
    expect(screen.queryByRole('button', { name: /Citation 2/i })).toBeNull();
  });

  it('shows honest unavailable message in SourcePreviewDrawer on 404', async () => {
    const getSource = vi.fn(async () => { throw new ApiError('not_found', 'Source not available', 404); });
    const citation = { documentId: 'doc-x', title: 'Hidden', status: 'Approved', version: '1.0.0', locator: 'p.1' };
    render(<SourcePreviewDrawer citation={citation} api={{ getSource }} onClose={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByText(/not available or your access has been revoked/i)).toBeInTheDocument();
    });
  });

  it('submits Decision Draft from DraftActionDialog with workstream and documentType', async () => {
    const createDecisionDraft = vi.fn(async () => ({
      draft: { id: 'draft-1', state: 'pending_review' },
      taskId: 'task-99',
      status: 'pending_review',
      excludedFromRetrieval: true,
    }));
    const onCreated = vi.fn();
    render(
      <DraftActionDialog
        open
        conversationId="conv-1"
        requestId="req-1"
        initialTitle="Governance update"
        initialContent="Proposed text"
        api={{ createDecisionDraft }}
        onClose={vi.fn()}
        onCreated={onCreated}
      />,
    );
    fireEvent.change(screen.getByLabelText('Workstream'), { target: { value: 'WS02' } });
    fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'policy' } });
    fireEvent.click(screen.getByRole('button', { name: /create draft/i }));
    await waitFor(() => expect(createDecisionDraft).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ draftId: 'draft-1', taskId: 'task-99', status: 'pending_review' }));
    expect(screen.getByRole('button', { name: /Open Task/i })).toBeInTheDocument();
  });
});

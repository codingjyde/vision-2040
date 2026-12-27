import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Markdown } from './Markdown';

describe('Markdown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders fenced code block language label and copies code', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<Markdown text={'```ts\nconst answer = 42;\n```'} />);
    expect(screen.getByText('ts')).toBeInTheDocument();
    expect(screen.getByText('const answer = 42;')).toBeInTheDocument();
    const copyBtn = screen.getByRole('button', { name: /copy code/i });
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('const answer = 42;'));
  });

  it('does not render unsafe javascript links or raw script tags as HTML', () => {
    const { container } = render(<Markdown text={'[bad](javascript:alert(1)) <script>alert(2)</script>'} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(2)</script>');
  });
});

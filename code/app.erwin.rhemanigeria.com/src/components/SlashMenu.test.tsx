import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SlashMenu } from './SlashMenu';

describe('SlashMenu', () => {
  const cmds = [
    { id: 'compact', trigger: '/compact', description: 'Summarise earlier turns' },
    { id: 'web', trigger: '/web', description: 'Toggle web search', disabled: true },
  ];

  it('renders nothing when empty', () => {
    const { container } = render(<SlashMenu commands={[]} activeIndex={0} onSelect={vi.fn()} onHover={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders options, marks active, and invokes onSelect only for enabled items', () => {
    const onSelect = vi.fn();
    render(<SlashMenu commands={cmds} activeIndex={0} onSelect={onSelect} onHover={vi.fn()} />);
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.mouseDown(options[1]!);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.mouseDown(options[0]!);
    expect(onSelect).toHaveBeenCalledWith(cmds[0]);
  });
});

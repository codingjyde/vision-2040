export interface SlashCommand {
  id: string;
  trigger: string;
  description: string;
  disabled?: boolean;
}

export function SlashMenu({
  commands,
  activeIndex,
  onSelect,
  onHover,
}: {
  commands: SlashCommand[];
  activeIndex: number;
  onSelect: (cmd: SlashCommand) => void;
  onHover: (index: number) => void;
}) {
  if (commands.length === 0) {
    return null;
  }

  return (
    <div role="listbox" aria-label="Slash commands" className="slash-menu">
      {commands.map((cmd, index) => (
        <div
          key={cmd.id}
          role="option"
          aria-selected={index === activeIndex}
          aria-disabled={cmd.disabled ?? false}
          className={`slash-menu-item${index === activeIndex ? ' is-active' : ''}${cmd.disabled ? ' is-disabled' : ''}`}
          onMouseEnter={() => onHover(index)}
          onMouseDown={(e) => { e.preventDefault(); if (!cmd.disabled) onSelect(cmd); }}
        >
          <span className="slash-cmd-trigger">{cmd.trigger}</span>
          <span className="slash-cmd-desc">{cmd.description}</span>
        </div>
      ))}
    </div>
  );
}

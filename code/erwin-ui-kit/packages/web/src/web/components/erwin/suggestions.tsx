interface SuggestionsProps {
  items: string[];
  onSelect: (text: string) => void;
  label?: string;
}

// Suggested prompts. Each is a real button, so keyboard and screen reader users can reach it.
export function Suggestions({ items, onSelect, label = "Suggested questions" }: SuggestionsProps) {
  return (
    <ul className="erwin-suggestions" aria-label={label}>
      {items.map((item) => (
        <li key={item}>
          <button type="button" onClick={() => onSelect(item)}>
            {item}
          </button>
        </li>
      ))}
    </ul>
  );
}

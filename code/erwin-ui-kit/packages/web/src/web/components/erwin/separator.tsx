interface SeparatorProps {
  orientation?: "horizontal" | "vertical";
}

// Decorative by default. Hairline uses the Line token.
export function Separator({ orientation = "horizontal" }: SeparatorProps) {
  if (orientation === "vertical") {
    return <div aria-hidden="true" className="erwin-separator--vertical" />;
  }
  return <hr className="erwin-separator" />;
}

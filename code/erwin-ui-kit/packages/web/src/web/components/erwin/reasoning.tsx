interface ReasoningProps {
  label?: string;
  steps: string[];
}

// Reasoning disclosure: collapsed by default, so the answer comes first.
export function Reasoning({ label = "How Erwin worked this out", steps }: ReasoningProps) {
  return (
    <details className="erwin-reasoning">
      <summary>{label}</summary>
      <ol>
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </details>
  );
}

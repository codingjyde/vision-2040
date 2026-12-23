interface LoaderProps {
  label?: string;
}

// Streaming loader. The dots stop under prefers-reduced-motion and the label stays for screen readers.
export function Loader({ label = "Erwin is writing the answer" }: LoaderProps) {
  return (
    <output className="erwin-loader">
      <span className="erwin-loader__dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {label}
    </output>
  );
}

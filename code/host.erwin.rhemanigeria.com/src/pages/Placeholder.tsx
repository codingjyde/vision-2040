// Route registered in chunk 1; completed in chunk 2.
export function Placeholder({ title }: { title: string }) {
  return (
    <section className="panel" aria-labelledby="placeholder-heading">
      <h1 id="placeholder-heading">{title}</h1>
      <p className="note">Not yet available. This section arrives in the next phase.</p>
    </section>
  );
}

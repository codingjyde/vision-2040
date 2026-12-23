import { Callout, Card, EmptyState, Skeleton, Button } from "../../components/erwin";

// States: empty, loading, error and not-measured. Each state says what happened and what to do next.
export function StatesSection() {
  return (
    <section id="states" className="erwin-section" aria-labelledby="states-heading">
      <h2 id="states-heading">States</h2>
      <span className="erwin-example-label">Example</span>

      <Card title="Empty" eyebrow="No records">
        <EmptyState title="No conversations yet" action={<Button variant="primary">Start a conversation</Button>}>
          Example: your conversations with Erwin appear here.
        </EmptyState>
      </Card>

      <Card title="Loading" eyebrow="Skeleton">
        <Skeleton lines={3} label="Example: loading the phase gate summary" />
      </Card>

      <Card title="Error" eyebrow="Recoverable">
        <Callout variant="error" title="The summary could not load">
          <p>Example: check your connection, then try again. Your work is saved.</p>
          <Button variant="secondary">Try again</Button>
        </Callout>
      </Card>

      <Card title="Not measured" eyebrow="A gap is not a zero">
        <p>
          When a value has not been measured, it shows as "Not measured" in every view. It is never shown as 0.
        </p>
      </Card>
    </section>
  );
}

import { Breadcrumb, Separator } from "../components/erwin";
import { AiSection } from "./showcase/ai";

// Conversations: the AI thread, composer and answer metadata.
export default function ConversationsPage() {
  return (
    <div>
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Conversations" }]} />
      <h1 style={{ marginTop: "var(--space-3)" }}>Conversations</h1>
      <p>Example conversation with Erwin. Answers show their sources and the status of each one.</p>
      <Separator />
      <AiSection />
    </div>
  );
}

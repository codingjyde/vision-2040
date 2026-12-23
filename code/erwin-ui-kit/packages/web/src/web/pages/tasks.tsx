import { Breadcrumb, Separator } from "../components/erwin";
import { TasksSection } from "./showcase/tasks";

// Tasks: task rows with approval actions, decision cards and a timeline.
export default function TasksPage() {
  return (
    <div>
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Tasks" }]} />
      <h1 style={{ marginTop: "var(--space-3)" }}>Tasks</h1>
      <p>Example tasks and decisions. Drafts need approval before they move on.</p>
      <Separator />
      <TasksSection />
    </div>
  );
}

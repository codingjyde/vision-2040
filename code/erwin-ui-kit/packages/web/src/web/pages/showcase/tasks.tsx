import { useState } from "react";
import { DecisionCard, TaskRow, Timeline, Card, useToast } from "../../components/erwin";
import type { RecordStatus } from "../../components/erwin/status-badge";

interface ExampleTask {
  id: string;
  title: string;
  owner: string;
  due: string;
  status: RecordStatus;
}

const initialTasks: ExampleTask[] = [
  { id: "t1", title: "Example: confirm readiness note", owner: "Finance", due: "15 January 2027", status: "draft" },
  { id: "t2", title: "Example: publish phase gate summary", owner: "Delivery", due: "8 January 2027", status: "approved" },
  { id: "t3", title: "Example: obtain assurance sign-off", owner: "Assurance", due: "12 January 2027", status: "blocked" },
];

// Tasks: task rows with approval actions, decision cards, and a dated timeline. Example data only.
export function TasksSection() {
  const [tasks, setTasks] = useState(initialTasks);
  const { toast } = useToast();

  function approve(id: string) {
    setTasks((current) => current.map((task) => (task.id === id ? { ...task, status: "approved" } : task)));
    toast({ message: "Example: task approved" });
  }

  return (
    <section id="tasks" className="erwin-section" aria-labelledby="tasks-heading">
      <h2 id="tasks-heading">Tasks and decisions</h2>
      <span className="erwin-example-label">Example</span>

      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "var(--space-3)" }} aria-label="Example tasks">
        {tasks.map((task) => (
          <li key={task.id}>
            <TaskRow
              title={task.title}
              owner={task.owner}
              due={task.due}
              status={task.status}
              onApprove={() => approve(task.id)}
              onEdit={() => toast({ message: "Example: editing opens here" })}
            />
          </li>
        ))}
      </ul>

      <DecisionCard
        kind="blocker"
        title="Example: assurance sign-off is blocked"
        summary="The gate cannot move until the assurance review is complete. Example text."
        owner="Assurance"
        due="12 January 2027"
      />
      <DecisionCard
        kind="decision"
        title="Example: choose the reporting date"
        summary="Decide whether the quarterly note moves to the first Monday. Example text."
        owner="Programme office"
        due="5 January 2027"
      />

      <Card title="Timeline" eyebrow="Example">
        <Timeline
          label="Example milestones"
          items={[
            { id: "m1", date: "2026-11-30", title: "Phase gate 1 approved", status: "approved" },
            { id: "m2", date: "2026-12-18", title: "Readiness note in draft", status: "draft" },
            { id: "m3", date: "2027-01-12", title: "Assurance sign-off", status: "blocked" },
          ]}
        />
      </Card>
    </section>
  );
}

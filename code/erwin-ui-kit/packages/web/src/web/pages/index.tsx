import { Breadcrumb, Separator } from "../components/erwin";
import { FoundationsSection } from "./showcase/foundations";
import { CoreUiSection } from "./showcase/core-ui";
import { FormsSection } from "./showcase/forms";
import { AvatarSection } from "./showcase/avatar";
import { AiSection } from "./showcase/ai";
import { TasksSection } from "./showcase/tasks";
import { DataSection } from "./showcase/data";
import { StatesSection } from "./showcase/states";

// Dashboard: the full Erwin UI kit, one anchored section per part. Sidebar links jump to these anchors.
export default function Index() {
  return (
    <div>
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Dashboard" }]} />
      <h1 style={{ marginTop: "var(--space-3)" }}>Erwin UI kit</h1>
      <p>Components, patterns and states for the Vision 2040 programme. Every figure and record is an example.</p>

      <Separator />
      <FoundationsSection />
      <CoreUiSection />
      <FormsSection />
      <AvatarSection />
      <AiSection />
      <TasksSection />
      <DataSection />
      <StatesSection />
    </div>
  );
}

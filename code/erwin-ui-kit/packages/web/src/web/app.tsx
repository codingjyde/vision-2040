import { Route, Switch } from "wouter";
import Index from "./pages/index";
import ConversationsPage from "./pages/conversations";
import TasksPage from "./pages/tasks";
import { Provider } from "./components/provider";
import { AppShell, ToastProvider } from "./components/erwin";
import { AgentFeedback } from "@runablehq/website-runtime";

// Example account. Illustrative only.
const account = { name: "Example user", role: "Programme team, Vision 2040" };

const tabs = [
  { label: "Dashboard", href: "/" },
  { label: "Conversations", href: "/conversations" },
  { label: "Tasks", href: "/tasks" },
];

// Workspace links jump to sections on the dashboard.
const workspaceItems = [
  { label: "Foundations", href: "/#foundations" },
  { label: "Core UI", href: "/#core-ui" },
  { label: "Forms", href: "/#forms" },
  { label: "Avatar and motion", href: "/#avatar" },
  { label: "AI and conversation", href: "/#ai" },
  { label: "Tasks and decisions", href: "/#tasks" },
  { label: "Data and reporting", href: "/#data" },
  { label: "States", href: "/#states" },
];

function App() {
  return (
    <Provider>
      <ToastProvider>
        <AppShell account={account} tabs={tabs} workspaceItems={workspaceItems}>
          <Switch>
            <Route path="/" component={Index} />
            <Route path="/conversations" component={ConversationsPage} />
            <Route path="/tasks" component={TasksPage} />
          </Switch>
        </AppShell>
      </ToastProvider>
      {/* Do not remove — off by default, activated by parent iframe via postMessage */}
      {import.meta.env.DEV && <AgentFeedback />}
    </Provider>
  );
}

export default App;

import type { ReactNode } from "react";
import { ShellHeader, type AccountInfo } from "./shell-header";
import { NavigationTabs, type NavTab } from "./navigation-tabs";
import { Sidebar, type SidebarItem } from "./sidebar";

interface AppShellProps {
  account: AccountInfo;
  tabs: NavTab[];
  workspaceItems: SidebarItem[];
  children: ReactNode;
}

// Page frame: skip link, header, section tabs, workspace sidebar, main content.
export function AppShell({ account, tabs, workspaceItems, children }: AppShellProps) {
  return (
    <div className="erwin-shell">
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <ShellHeader account={account} />
      <NavigationTabs label="Sections" items={tabs} />
      <div className="erwin-shell__body">
        <Sidebar label="Workspace" title="Workspace" items={workspaceItems} />
        <main id="main" className="erwin-shell__main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

import { useState } from "react";
import {
  Accordion,
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  DropdownMenu,
  EmptyState,
  Pagination,
  Popover,
  Sheet,
  StatusBadge,
  Tooltip,
  useToast,
} from "../../components/erwin";

// Core UI: buttons, status, callouts, disclosure, overlays and menus. Every example is illustrative.
export function CoreUiSection() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [page, setPage] = useState(3);
  const { toast } = useToast();

  return (
    <section id="core-ui" className="erwin-section" aria-labelledby="core-ui-heading">
      <h2 id="core-ui-heading">Core UI</h2>
      <span className="erwin-example-label">Example</span>

      <Card title="Buttons" eyebrow="Variants">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)" }}>
          <Button variant="primary">Approve phase gate</Button>
          <Button variant="secondary">Export summary</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="destructive">Remove draft</Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Button variant="secondary" loading loadingLabel="Saving the draft">
            Save draft
          </Button>
        </div>
      </Card>

      <Card title="Status" eyebrow="Text plus colour">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
          <StatusBadge status="approved" />
          <StatusBadge status="draft" />
          <StatusBadge status="blocked" />
          <Badge>Programme note</Badge>
          <Badge>Owner group: Finance</Badge>
        </div>
      </Card>

      <Callout variant="info" title="Information">
        Reporting closes on the last working day of the month.
      </Callout>
      <Callout variant="warning" title="Warning">
        Two phase gate dates fall on the same day.
      </Callout>
      <Callout variant="error" title="Error">
        The last save failed. Your changes are still on this screen.
      </Callout>
      <Callout variant="success" title="Success">
        The draft was approved and moved to the record.
      </Callout>

      <Card title="Accordion and collapsible" eyebrow="Disclosure">
        <Accordion
          items={[
            { id: "a1", title: "What is a phase gate?", content: <p>A review point where the programme confirms the next phase. Example text.</p>, defaultOpen: true },
            { id: "a2", title: "Who signs off a gate?", content: <p>The accountable owner, after the assurance check. Example text.</p> },
          ]}
        />
      </Card>

      <Card title="Dialog, sheet and popover" eyebrow="Overlays">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)" }}>
          <Button variant="secondary" onClick={() => setDialogOpen(true)}>
            Open dialog
          </Button>
          <Button variant="secondary" onClick={() => setSheetOpen(true)}>
            Open sheet
          </Button>
          <Popover triggerLabel="Show note">
            <p style={{ margin: 0 }}>Example note. Popovers close on Escape or an outside click.</p>
          </Popover>
        </div>
        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="Confirm the gate date"
          description="Example dialog. Focus stays inside until it closes."
          actions={
            <>
              <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => setDialogOpen(false)}>
                Confirm
              </Button>
            </>
          }
        >
          <p>Example content for the dialog.</p>
        </Dialog>
        <Sheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="Example details"
          description="A sheet slides in from the edge on wide screens."
          actions={
            <Button variant="secondary" onClick={() => setSheetOpen(false)}>
              Close
            </Button>
          }
        >
          <p>Example content for the sheet.</p>
        </Sheet>
      </Card>

      <Card title="Tooltip and menu" eyebrow="Hints and actions">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)", alignItems: "center" }}>
          <Tooltip label="Shows the last saved time">
            <Button variant="ghost">Saved</Button>
          </Tooltip>
          <DropdownMenu
            triggerLabel="Record actions"
            items={[
              { label: "Duplicate", onSelect: () => toast({ message: "Example: record duplicated" }) },
              { label: "Export", onSelect: () => toast({ message: "Example: export started" }) },
              { label: "Delete", onSelect: () => toast({ message: "Example: delete confirmed" }), destructive: true },
            ]}
          />
        </div>
      </Card>

      <Card title="Toast" eyebrow="Notifications">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)" }}>
          <Button variant="secondary" onClick={() => toast({ message: "Example: changes saved" })}>
            Show a toast
          </Button>
          <Button
            variant="secondary"
            onClick={() => toast({ message: "Example: draft removed", actionLabel: "Undo", onAction: () => toast({ message: "Example: draft restored" }) })}
          >
            Show a toast with action
          </Button>
        </div>
        <p className="erwin-helper">Toasts stay until dismissed. They are announced politely and never move focus.</p>
      </Card>

      <Card title="Pagination" eyebrow="Long lists">
        <Pagination page={page} pageCount={12} onPageChange={setPage} label="Example records pagination" />
      </Card>

      <Card title="Empty state" eyebrow="No records yet">
        <EmptyState
          title="No tasks for this phase"
          action={<Button variant="primary">Create a task</Button>}
        >
          Example: tasks you create for this phase appear here.
        </EmptyState>
      </Card>
    </section>
  );
}

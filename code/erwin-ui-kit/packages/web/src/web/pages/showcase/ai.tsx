import { useState } from "react";
import {
  Card,
  Loader,
  ModelStatus,
  PromptComposer,
  Reasoning,
  RequestMessage,
  ResponseMessage,
  Sources,
  Suggestions,
  Thread,
  FeedbackBar,
  CitationMarker,
} from "../../components/erwin";
import type { ComposerStatus } from "../../components/erwin/composer";

const sources = [
  { id: "s1", title: "Phase gate guidance (example)", status: "approved" as const, version: "v3.1", href: "#s1" },
  { id: "s2", title: "Draft reporting note (example)", status: "draft" as const, version: "v0.4", href: "#s2" },
];

// AI and conversation: the thread, messages, composer and answer metadata. All text is example copy.
// Erwin's answers always show sources and the status of each source.
export function AiSection({ withComposer = true }: { withComposer?: boolean }) {
  const [composerStatus, setComposerStatus] = useState<ComposerStatus>("ready");
  const [sent, setSent] = useState<string[]>([]);

  return (
    <section id="ai" className="erwin-section" aria-labelledby="ai-heading">
      <h2 id="ai-heading">AI and conversation</h2>
      <span className="erwin-example-label">Example conversation</span>

      <Thread label="Example conversation with Erwin">
        <RequestMessage time="09:12">What is the status of phase gate 2?</RequestMessage>
        <ResponseMessage time="09:12" state="streaming">
          <p>Phase gate 2 is in draft. The readiness note is awaiting the finance review. Example answer.</p>
          <p>
            Two sources were used <CitationMarker n={1} source={sources[0]} /> and{" "}
            <CitationMarker n={2} source={sources[1]} />.
          </p>
          <Reasoning steps={["Found the gate record.", "Checked the readiness note status.", "Matched it to the review schedule."]} />
          <Sources items={sources} />
          <FeedbackBar
            onCopy={() => undefined}
            onApproveDraft={() => undefined}
            onDismiss={() => undefined}
            onSaveCard={() => undefined}
          />
        </ResponseMessage>
        {sent.map((text, index) => (
          <RequestMessage key={`${text}-${index}`} time="09:14">
            {text}
          </RequestMessage>
        ))}
        {composerStatus === "streaming" && <Loader />}
      </Thread>

      {withComposer && (
        <Card title="Ask Erwin" eyebrow="Composer">
          <Suggestions
            items={["Summarise phase gate 2", "What is blocked this week?", "Draft a reporting note"]}
            onSelect={(text) => setSent((current) => [...current, text])}
          />
          <PromptComposer
            status={composerStatus}
            onSend={(text) => {
              setSent((current) => [...current, text]);
              setComposerStatus("streaming");
              window.setTimeout(() => setComposerStatus("ready"), 1200);
            }}
            onStop={() => setComposerStatus("ready")}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
            {(["ready", "streaming", "queued", "rate-limited"] as ComposerStatus[]).map((status) => (
              <button
                key={status}
                type="button"
                className="erwin-badge"
                aria-pressed={composerStatus === status}
                onClick={() => setComposerStatus(status)}
                style={{ minHeight: 44, cursor: "pointer" }}
              >
                Show {status.replace("-", " ")}
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card title="Model status" eyebrow="Shown above each answer set">
        <ModelStatus model="Example model A" state="active" updated="Example: 23 December 2026, 09:00" />
        <ModelStatus
          model="Example model B"
          state="fallback"
          updated="Example: 23 December 2026, 08:40"
          fallbackNote="Example: the primary model is busy, so a backup answered."
        />
        <ModelStatus model="Example model C" state="degraded" updated="Example: 23 December 2026, 08:10" />
      </Card>
    </section>
  );
}

import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "./button";
import { Callout } from "./callout";
import { cx } from "./cx";

export type ComposerStatus = "ready" | "streaming" | "queued" | "rate-limited";

interface PromptComposerProps {
  status?: ComposerStatus;
  maxLength?: number;
  onSend: (text: string) => void;
  onStop?: () => void;
}

// Prompt composer. Enter adds a new line; Ctrl or Cmd plus Enter sends. Stop replaces Send while Erwin is streaming.
export function PromptComposer({ status = "ready", maxLength = 1000, onSend, onStop }: PromptComposerProps) {
  const [text, setText] = useState("");
  const id = useId();
  const counterId = `${id}-count`;
  const remaining = maxLength - text.length;
  const limited = status === "rate-limited";
  const streaming = status === "streaming";
  const canSend = text.trim().length > 0 && remaining >= 0 && !limited && !streaming;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    onSend(text.trim());
    setText("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form className="erwin-composer" onSubmit={submit}>
      {limited && (
        <Callout variant="warning" title="You have asked a lot of questions in a short time">
          Wait about 30 seconds, then send again. Your draft has been kept.
        </Callout>
      )}
      <label htmlFor={`${id}-input`} className="visually-hidden">
        Ask Erwin
      </label>
      <textarea
        id={`${id}-input`}
        aria-label="Ask Erwin"
        value={text}
        placeholder="Ask about a document, decision or task"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-describedby={counterId}
        aria-invalid={remaining < 0 || undefined}
        disabled={limited}
      />
      <div className="erwin-composer__footer">
        <span id={counterId} className={cx("erwin-helper", remaining < 0 && "erwin-error")}>
          {remaining < 0
            ? `Too long by ${Math.abs(remaining)} characters`
            : `${remaining.toLocaleString("en-GB")} characters left`}
          {" · "}Ctrl or Cmd plus Enter to send
        </span>
        <span style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          {status === "queued" && (
            <output className="erwin-helper">
              Queued. Erwin will answer after the current reply.
            </output>
          )}
          {streaming && onStop ? (
            <Button variant="secondary" onClick={onStop}>
              Stop
            </Button>
          ) : (
            <Button type="button" onClick={() => submit()} disabled={!canSend}>
              {status === "queued" ? "Queue question" : "Send"}
            </Button>
          )}
        </span>
      </div>
    </form>
  );
}

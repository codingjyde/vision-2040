import { Button } from "./button";

interface FeedbackBarProps {
  onCopy?: () => void;
  onApproveDraft?: () => void;
  onDismiss?: () => void;
  onSaveCard?: () => void;
}

// Actions under an answer. Approving a draft is a record change, so it is labelled as such.
export function FeedbackBar({ onCopy, onApproveDraft, onDismiss, onSaveCard }: FeedbackBarProps) {
  return (
    <section aria-label="Answer actions" className="erwin-feedback-bar">
      {onCopy && (
        <Button variant="ghost" onClick={onCopy} className="erwin-feedback-bar__button">
          Copy answer
        </Button>
      )}
      {onApproveDraft && (
        <Button variant="ghost" onClick={onApproveDraft}>
          Approve draft
        </Button>
      )}
      {onSaveCard && (
        <Button variant="ghost" onClick={onSaveCard}>
          Save as knowledge card
        </Button>
      )}
      {onDismiss && (
        <Button variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
    </section>
  );
}

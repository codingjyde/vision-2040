import type { ReactNode } from "react";
import { Avatar, type AvatarState } from "./avatar";

interface RequestMessageProps {
  time?: string;
  children: ReactNode;
}

// A user's Request: right-aligned, Erwin Ink, labelled "You".
export function RequestMessage({ time, children }: RequestMessageProps) {
  return (
    <article className="erwin-message erwin-message--request">
      <div className="erwin-message__byline">
        <span>You</span>
        {time && <time className="erwin-message__time">{time}</time>}
      </div>
      <div className="erwin-message__bubble">{children}</div>
    </article>
  );
}

interface ResponseMessageProps {
  time?: string;
  state?: AvatarState;
  children: ReactNode;
}

// Erwin's Response: left-aligned on Paper Grey, with the avatar and byline.
export function ResponseMessage({ time, state = "idle", children }: ResponseMessageProps) {
  return (
    <article className="erwin-message erwin-message--response">
      <div className="erwin-message__byline">
        <Avatar size={32} state={state} />
        <span>Erwin</span>
        {time && <time className="erwin-message__time">{time}</time>}
      </div>
      <div className="erwin-message__bubble">{children}</div>
    </article>
  );
}

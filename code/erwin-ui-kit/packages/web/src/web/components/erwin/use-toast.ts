import { useContext } from "react";
import { ToastContext, type ToastContextValue } from "./toast-context";

// Returns toast() for the nearest ToastProvider. Toasts stay until dismissed, so no one loses a message to a timer.
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return context;
}

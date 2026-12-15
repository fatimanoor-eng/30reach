import type { ReactNode } from "react";
import type { ButtonVariant } from "./Button";

export type ModalAction = {
  label: string;
  variant?: ButtonVariant;
  onClick: () => void;
  icon?: ReactNode;
  disabled?: boolean;
  /** Take the focus when the dialog opens (instead of the first button in it, e.g. a destructive one). */
  autoFocus?: boolean;
};

/** Shared props for Dialog, BottomSheet and ResponsiveDialog (confirm pattern). */
export type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  /** e.g. <BlipError /> above the title */
  illustration?: ReactNode;
  children?: ReactNode;
  primary?: ModalAction;
  /** Set to null to hide the Cancel button. */
  cancelLabel?: string | null;
  /** "center": everything centred — Blip, title, text, buttons (confirm pattern, 05b status cards). */
  align?: "start" | "center";
  /** Blip size: "sm" 64 px (confirm pattern), "lg" 112 px (status cards). Default: lg if centred, else sm. */
  illustrationSize?: "sm" | "lg";
  /** Dialog width: "md" (440 px, confirm), "lg" (520 px, 05b pulling card) or "xl" (820 px, 19l versions
   * for other platforms). Sheets are always full width. */
  size?: "md" | "lg" | "xl";
  /** Shown at the start of the button row on tablet/desktop (e.g. "Credits used so far · 71"). */
  footer?: ReactNode;
};

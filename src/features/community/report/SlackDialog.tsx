import { Copy, Link2 } from "lucide-react";
import { useState } from "react";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { useToast } from "../../../components/toast-context";
import type { FrozenReport } from "./report-data";
import { weekLabel } from "./report-rules";
import { type SlackLength, slackText } from "./report-slack";

/** "Copy for Slack" (Figma 25c): Full or Numbers only, a preview of the text, Copy text. */
export function SlackDialog({
  open,
  onClose,
  report,
  finalized,
}: {
  open: boolean;
  onClose: () => void;
  report: FrozenReport;
  /** A finalized report (else the draft as it stands). */
  finalized: boolean;
}) {
  const [length, setLength] = useState<SlackLength>("full");
  const toast = useToast();
  const text = slackText(report, length);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: "Copied. Paste it in Slack.", pose: "success" });
      onClose();
    } catch {
      toast.show({ title: "Couldn’t copy. Select the text and copy it yourself.", pose: "error" });
    }
  }
  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title="Copy for Slack"
      description={`Week report · ${weekLabel(report.week)} · ${finalized ? `finalized by ${report.frozenBy}` : "draft, not finalized yet"}`}
      size="lg"
      cancelLabel="Close"
      primary={{
        label: "Copy text",
        icon: <Copy size={16} aria-hidden="true" />,
        onClick: () => void copy(),
      }}
    >
      <div className="mt-1 flex flex-col gap-4">
        <SegmentedControl
          label="How much"
          value={length}
          onChange={setLength}
          options={[
            { value: "full", label: "Full" },
            { value: "numbers", label: "Numbers only" },
          ]}
        />
        <div className="flex flex-col gap-2 rounded-tile border border-line bg-soft/40 px-4 py-3.5">
          <p className="text-small font-medium text-muted">Preview</p>
          <pre
            data-testid="slack-preview"
            className="max-h-80 overflow-y-auto font-sans text-body-sm break-words whitespace-pre-wrap"
          >
            {text}
          </pre>
        </div>
        <p className="flex items-start gap-1.5 text-small text-muted">
          <Link2 size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          Links are the reply links you added. Posts without one are listed without a link.
        </p>
      </div>
    </ResponsiveDialog>
  );
}

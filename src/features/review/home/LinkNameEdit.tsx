// Polish round (16 Dec 2026): the link's name on its page is the way to rename it. A click (or Enter) turns it into a
// field: Enter or leaving the field saves, Esc puts the name back. Names are unique per client, as in Link settings
// (which keeps its Name field too).
import { PenLine } from "lucide-react";
import { useRef, useState } from "react";
import { useToast } from "../../../components/toast-context";
import { type ReviewLink, useUpdateLink } from "../review-api";

const NAME_MAX = 80;

export function LinkNameEdit({ clientId, link }: { clientId: string; link: ReviewLink }) {
  const toast = useToast();
  const update = useUpdateLink(clientId);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(link.name);
  const done = useRef(false);

  const start = () => {
    done.current = false;
    setValue(link.name);
    setEditing(true);
  };
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    const next = value.trim().replace(/\s+/g, " ");
    if (!save || !next || next === link.name) return;
    update.mutate(
      { id: link.id, name: next },
      {
        onSuccess: (l) => toast.show({ title: `Renamed to ${l.name}`, pose: "success" }),
        onError: (e) => toast.show({ title: e.message, pose: "error" }),
      },
    );
  };

  if (editing)
    return (
      <input
        aria-label="Link name"
        autoFocus
        value={value}
        maxLength={NAME_MAX}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            finish(false);
          }
        }}
        className="-mx-2 w-[min(100%,36rem)] rounded-control border border-ink bg-surface px-2 outline-none"
        style={{ font: "inherit", letterSpacing: "inherit" }}
      />
    );
  return (
    <button
      type="button"
      onClick={start}
      title="Click to rename"
      aria-label={`${update.isPending ? value : link.name}, rename`}
      className="group -mx-2 inline-flex max-w-full items-center gap-2 rounded-control px-2 text-left hover:bg-soft focus-visible:bg-soft"
    >
      <span className="min-w-0 break-words">{update.isPending ? value.trim() : link.name}</span>
      <PenLine
        size={18}
        aria-hidden="true"
        className="shrink-0 text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100"
      />
    </button>
  );
}

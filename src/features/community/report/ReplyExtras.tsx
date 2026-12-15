import { Check, Link2 } from "lucide-react";
import { useId, useState } from "react";
import { useToast } from "../../../components/toast-context";
import { useSetCommunityExtras } from "../community-api";
import type { CommunityPost } from "../community-feed";
import { StarToggle } from "./LogWorkDialog";
import { checkUrl } from "./report-rules";

/**
 * Under a commented post (Figma 25a, M25a): "Link to your reply" (optional; saves when you paste it, press Enter or
 * leave the field) and the star for this week's report. Neither is needed: Mark as commented stays one step.
 */
export function ReplyExtras({ post }: { post: CommunityPost }) {
  const id = useId();
  const setExtras = useSetCommunityExtras();
  const toast = useToast();
  const [value, setValue] = useState(post.reply_url ?? "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  // Another post opened in the same panel, or the link changed elsewhere (adjusted while rendering).
  const shownKey = `${post.id}|${post.reply_url ?? ""}`;
  const [shownFor, setShownFor] = useState(shownKey);
  if (shownFor !== shownKey) {
    setShownFor(shownKey);
    setValue(post.reply_url ?? "");
    setError("");
    setSaved(false);
  }

  function save(raw: string, highlight = post.highlight) {
    const checked = checkUrl(raw);
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setError("");
    if (checked.url === (post.reply_url ?? null) && highlight === post.highlight) return;
    if (checked.url) setValue(checked.url);
    setExtras.mutate(
      { id: post.id, replyUrl: checked.url, highlight },
      {
        onSuccess: () => setSaved(raw !== "" || highlight !== post.highlight),
        onError: () => toast.show({ title: "Couldn’t save that. Try again.", pose: "error" }),
      },
    );
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="text-body-sm font-medium">
          Link to your reply <span className="font-normal text-muted">optional</span>
        </label>
        <div
          className={`flex min-h-11 items-center gap-2 rounded-control border bg-surface px-3 focus-within:border-ink ${error ? "border-spark" : "border-line"}`}
        >
          <Link2 size={16} aria-hidden="true" className="shrink-0 text-muted" />
          <input
            id={id}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setSaved(false);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text").trim();
              if (!text) return;
              e.preventDefault();
              setValue(text);
              save(text);
            }}
            onBlur={() => save(value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save(value);
              }
            }}
            placeholder="Paste the link (you can add it later)"
            inputMode="url"
            aria-invalid={!!error || undefined}
            aria-describedby={`${id}-msg`}
            className="min-w-0 flex-1 bg-transparent py-2.5 text-body-sm outline-none placeholder:text-muted"
          />
          {saved && !error && (
            <Check size={16} aria-label="Saved" role="img" className="shrink-0 text-fresh" />
          )}
        </div>
        <p id={`${id}-msg`} className={`text-small ${error ? "text-spark-text" : "text-muted"}`}>
          {error || "The week report links to it."}
        </p>
      </div>
      <StarToggle
        on={post.highlight}
        onChange={(on) => save(value, on)}
        hint="You can add what happened in the week report"
      />
    </div>
  );
}

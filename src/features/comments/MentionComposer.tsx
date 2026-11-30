import { ArrowUp } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { initialsFor } from "../../lib/auth/domain";
import {
  insertMention,
  matchPeople,
  type Mentionable,
  mentionedIds,
  mentionQuery,
} from "./mentions";
import { COMMENT_MAX, useMentionables } from "./use-mentionables";

/**
 * Comment box with @mentions (Figma 20b composer / M25 phone bar). Typing "@" lists the team; ↑ ↓ pick,
 * Enter or Tab inserts, Esc closes the list. Enter posts (Shift+Enter = new line).
 * - `variant="full"` (20b): the box, the list under the text, "@ to mention · they get a notification",
 *   and a Comment button.
 * - `variant="compact"` (M25 / idea comments): one line, the list above it, a send button inside.
 */
export function MentionComposer({
  onSubmit,
  placeholder = "Add a comment…",
  submitLabel = "Comment",
  variant = "full",
  autoFocus = false,
  onCancel,
  label = "Add a comment",
}: {
  /** Resolves when saved (the box clears); rejects to keep the text and show an error. */
  onSubmit: (body: string, mentions: string[]) => Promise<void>;
  placeholder?: string;
  submitLabel?: string;
  variant?: "full" | "compact";
  autoFocus?: boolean;
  /** Replies: a Cancel button beside Comment. */
  onCancel?: () => void;
  label?: string;
}) {
  const people = useMentionables();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const listId = useId();

  const matches = query ? matchPeople(people, query.query) : [];
  const listOpen = !!query && matches.length > 0;
  const canPost = text.trim() !== "" && !busy;

  const sync = (value: string, caret: number) => {
    setText(value);
    setFailed(false);
    setQuery(mentionQuery(value, caret));
    setActive(0);
  };

  const pick = (p: Mentionable) => {
    if (!query) return;
    const caret = ref.current?.selectionStart ?? text.length;
    const next = insertMention(text, query.start, caret, p.label);
    setText(next.text);
    setPicked((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]));
    setQuery(null);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const post = async () => {
    if (!canPost) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSubmit(text.trim().slice(0, COMMENT_MAX), mentionedIds(text, picked));
      setText("");
      setPicked([]);
      setQuery(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (listOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        setActive((i) => (i + d + matches.length) % matches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(matches[Math.min(active, matches.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // not the drawer
        setQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void post();
    }
  }

  const list = listOpen && (
    <div className="rounded-control border border-line bg-surface p-1 shadow-sm">
      <ul id={listId} role="listbox" aria-label="Mention someone">
        {matches.map((p, i) => (
          <li
            key={p.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // Keep focus in the text box.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(p)}
            onMouseEnter={() => setActive(i)}
            className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2 md:min-h-10 ${
              i === active ? "bg-bg" : ""
            }`}
          >
            <Avatar initials={initialsFor(p.name, p.email)} tone="user" />
            <span className="text-body-sm">{p.label}</span>
            <span className="min-w-0 truncate font-mono text-label text-muted">{p.email}</span>
          </li>
        ))}
      </ul>
      <p className="px-2 pt-1 pb-1.5 text-label text-muted">
        Only the Breakthirty team can be mentioned
      </p>
    </div>
  );

  const textarea = (
    <textarea
      ref={ref}
      id={inputId}
      rows={variant === "full" ? 2 : 1}
      value={text}
      maxLength={COMMENT_MAX}
      autoFocus={autoFocus}
      placeholder={placeholder}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={listOpen}
      aria-controls={listOpen ? listId : undefined}
      aria-activedescendant={listOpen ? `${listId}-${active}` : undefined}
      onChange={(e) => sync(e.target.value, e.target.selectionStart)}
      onSelect={(e) =>
        setQuery(mentionQuery(e.currentTarget.value, e.currentTarget.selectionStart))
      }
      onBlur={() => setQuery(null)}
      onKeyDown={onKeyDown}
      className={`[field-sizing:content] max-h-40 w-full flex-1 resize-none bg-transparent text-body-sm outline-none placeholder:text-muted ${
        variant === "full" ? "min-h-12" : "min-h-11 py-3 leading-5 md:min-h-9 md:py-2"
      }`}
    />
  );

  const error = failed && (
    <p role="alert" className="text-small text-spark">
      Couldn’t post the comment. Check your connection and try again.
    </p>
  );

  if (variant === "compact") {
    return (
      <div className="flex flex-col gap-2">
        {list}
        <div className="flex items-end gap-2 rounded-control border border-line bg-surface px-3 focus-within:border-ink">
          <label htmlFor={inputId} className="sr-only">
            {label}
          </label>
          {textarea}
          {text.trim() && (
            <button
              type="button"
              onClick={() => void post()}
              disabled={!canPost}
              aria-label={submitLabel}
              className="mb-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-ink text-white disabled:opacity-40 md:size-7"
            >
              <ArrowUp size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 rounded-card border border-line bg-surface px-3.5 pt-3 pb-3 focus-within:border-ink">
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        {textarea}
        {list}
        <div className="flex items-center justify-between gap-3">
          <p className="mono-label text-muted max-md:hidden">
            @ to mention · they get a notification
          </p>
          <div className="ml-auto flex items-center gap-2">
            {onCancel && (
              <Button variant="text" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
            )}
            <Button onClick={() => void post()} disabled={!canPost}>
              {busy ? "Posting…" : submitLabel}
            </Button>
          </div>
        </div>
      </div>
      {error}
    </div>
  );
}

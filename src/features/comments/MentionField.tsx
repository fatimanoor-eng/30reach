import {
  forwardRef,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Avatar } from "../../components/Avatar";
import { initialsFor } from "../../lib/auth/domain";
import {
  insertMention,
  matchPeople,
  type Mentionable,
  mentionedIds,
  mentionQuery,
} from "./mentions";
import { useMentionables } from "./use-mentionables";

/**
 * A controlled text box with @mentions (Polish round, 16 Dec 2026), for Review's notes: the rail's box, a
 * reply, and the note for a new pin. Typing "@" lists the team above the box; ↑ ↓ pick, Enter or Tab inserts,
 * Esc closes the list. Enter (without Shift) calls `onEnter`. `onChange` gets the text and the ids of the
 * people still mentioned in it. The parent must be `relative`: the list sits above it.
 */
export const MentionField = forwardRef<
  HTMLTextAreaElement,
  {
    id: string;
    value: string;
    onChange: (text: string, mentions: string[]) => void;
    onEnter: () => void;
    placeholder?: string;
    rows?: number;
    autoFocus?: boolean;
    maxLength?: number;
    className?: string;
  }
>(function MentionField(
  { id, value, onChange, onEnter, placeholder, rows = 1, autoFocus, maxLength = 2000, className },
  outer,
) {
  const people = useMentionables();
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(outer, () => ref.current as HTMLTextAreaElement);
  const listId = useId();

  const matches = query ? matchPeople(people, query.query) : [];
  const listOpen = !!query && matches.length > 0;

  const change = (text: string, list = picked) => onChange(text, mentionedIds(text, list));

  const pick = (p: Mentionable) => {
    if (!query) return;
    const caret = ref.current?.selectionStart ?? value.length;
    const next = insertMention(value, query.start, caret, p.label);
    const list = picked.some((x) => x.id === p.id) ? picked : [...picked, p];
    setPicked(list);
    setQuery(null);
    change(next.text, list);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(next.caret, next.caret);
    });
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
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onEnter();
    }
  }

  return (
    <>
      {listOpen && (
        <div
          data-testid="mention-list"
          className="absolute right-0 bottom-full left-0 z-20 mb-1 rounded-control border border-line bg-surface p-1 shadow-lg"
        >
          <ul id={listId} role="listbox" aria-label="Mention someone">
            {matches.map((p, i) => (
              <li
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                onMouseEnter={() => setActive(i)}
                className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2 md:min-h-10 ${
                  i === active ? "bg-bg" : ""
                }`}
              >
                <Avatar initials={initialsFor(p.name, p.email)} tone="user" />
                <span className="text-body-sm">{p.label}</span>
                <span className="min-w-0 truncate text-small text-muted">{p.email}</span>
              </li>
            ))}
          </ul>
          <p className="px-2 pt-1 pb-1.5 text-label text-muted">
            They get a notification. Only the team can be mentioned.
          </p>
        </div>
      )}
      <textarea
        ref={ref}
        id={id}
        rows={rows}
        value={value}
        maxLength={maxLength}
        autoFocus={autoFocus}
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listOpen}
        aria-controls={listOpen ? listId : undefined}
        aria-activedescendant={listOpen ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          change(e.target.value);
          setQuery(mentionQuery(e.target.value, e.target.selectionStart));
          setActive(0);
        }}
        onSelect={(e) =>
          setQuery(mentionQuery(e.currentTarget.value, e.currentTarget.selectionStart))
        }
        onBlur={() => setQuery(null)}
        onKeyDown={onKeyDown}
        className={className}
      />
    </>
  );
});

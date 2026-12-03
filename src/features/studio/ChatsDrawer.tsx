import { format, isToday, isYesterday } from "date-fns";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { buttonClass } from "../../components/button-class";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { ModalPresence } from "../../components/ModalPresence";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { useClientPath } from "../../lib/useClient";
import type { ChatRow } from "./blip-logic";
import { useChatActions, useChats } from "./chat-api";

function when(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return `Today ${format(d, "HH:mm")}`;
  if (isYesterday(d)) return "Yesterday";
  return format(d, "EEE d MMM");
}

/**
 * Chat history (2 Dec 2026): this client's chats with Blip, newest first (title, date), plus "New chat".
 * Opened from the history icon in the chat header; like the Versions drawer, a full-screen sheet on phones.
 * Private chats (3 Dec): only yours; each with Rename (inline) and Delete (with a confirm; its posts stay).
 */
export function ChatsDrawer({
  open,
  onClose,
  clientId,
  currentId,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string | undefined;
  currentId: string | undefined;
}) {
  const path = useClientPath();
  const navigate = useNavigate();
  const toast = useToast();
  const chats = useChats(open ? clientId : undefined, 100);
  const { rename, remove } = useChatActions(clientId);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<ChatRow | null>(null);

  function save() {
    if (!editing) return;
    const title = editing.title.trim();
    if (!title) return setEditing(null);
    rename.mutate(
      { id: editing.id, title },
      {
        onSuccess: () => setEditing(null),
        onError: () => toast.show({ title: "Couldn’t rename the chat. Try again.", pose: "error" }),
      },
    );
  }

  const iconButton =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-9";
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Chats"
      backLabel="Chat"
      footer={
        <Link to={path("/studio")} onClick={onClose} className={buttonClass("primary", "w-full")}>
          <Plus size={16} aria-hidden="true" />
          New chat
        </Link>
      }
    >
      {chats.isError ? (
        <LoadError title="Couldn’t load the chats" onRetry={() => void chats.refetch()} />
      ) : chats.isPending ? (
        <div aria-busy="true" aria-label="Loading the chats" className="flex flex-col gap-2">
          <SkeletonCard className="h-14" />
          <SkeletonCard className="h-14" />
        </div>
      ) : chats.data.length ? (
        <ul aria-label="Chats with Blip" className="flex flex-col gap-1">
          {chats.data.map((c) => {
            const current = c.id === currentId;
            const name = c.title || "Untitled chat";
            if (editing?.id === c.id)
              return (
                <li key={c.id}>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      save();
                    }}
                    className="flex min-h-14 items-center gap-2 rounded-card bg-soft px-2 py-2"
                  >
                    <input
                      autoFocus
                      value={editing.title}
                      maxLength={120}
                      aria-label="Chat name"
                      onChange={(e) => setEditing({ id: c.id, title: e.target.value })}
                      onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                      className="min-h-11 min-w-0 flex-1 rounded-control border border-line bg-surface px-3 text-body-sm outline-none focus:border-ink md:min-h-9"
                    />
                    <button
                      type="submit"
                      disabled={rename.isPending}
                      className="min-h-11 px-2 text-body-sm font-medium hover:underline md:min-h-9"
                    >
                      {rename.isPending ? "Saving…" : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      className="min-h-11 px-2 text-body-sm text-muted hover:text-ink md:min-h-9"
                    >
                      Cancel
                    </button>
                  </form>
                </li>
              );
            return (
              <li
                key={c.id}
                className={`flex items-center gap-1 rounded-card pr-1 hover:bg-soft ${current ? "bg-soft" : ""}`}
              >
                <Link
                  to={path(`/studio/chat/${c.id}`)}
                  onClick={onClose}
                  aria-current={current ? "page" : undefined}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2"
                >
                  <span className="min-w-0 flex-1 truncate text-body-sm">{name}</span>
                  <span className="shrink-0 mono-label text-muted">
                    {current ? "Open" : when(c.updated_at)}
                  </span>
                </Link>
                <button
                  type="button"
                  aria-label={`Rename ${name}`}
                  onClick={() => setEditing({ id: c.id, title: c.title })}
                  className={iconButton}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${name}`}
                  onClick={() => setDeleting(c)}
                  className={iconButton}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          label="Studio"
          title="No chats yet"
          text="Start one in Studio: describe a post and Blip makes 4 options."
        />
      )}
      <ModalPresence open={!!deleting}>
        <ConfirmDialog
          open={!!deleting}
          onClose={() => !remove.isPending && setDeleting(null)}
          title="Delete this chat?"
          description="The posts it made stay in Studio."
          confirmLabel="Delete chat"
          busy={remove.isPending}
          onConfirm={() => {
            const c = deleting;
            if (!c) return;
            remove.mutate(c.id, {
              onSuccess: () => {
                setDeleting(null);
                toast.show({ title: "Chat deleted", pose: "success" });
                // The open chat is gone: back to Studio.
                if (c.id === currentId) {
                  onClose();
                  navigate(path("/studio"));
                }
              },
              onError: () =>
                toast.show({ title: "Couldn’t delete the chat. Try again.", pose: "error" }),
            });
          }}
        />
      </ModalPresence>
    </Drawer>
  );
}

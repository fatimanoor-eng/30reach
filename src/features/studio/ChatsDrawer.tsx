import { format, isToday, isYesterday } from "date-fns";
import { Plus } from "lucide-react";
import { Link } from "react-router";
import { buttonClass } from "../../components/button-class";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useClientPath } from "../../lib/useClient";
import { useChats } from "./chat-api";
import { ChatMenu } from "./ChatMenu";

function when(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return `Today ${format(d, "HH:mm")}`;
  if (isYesterday(d)) return "Yesterday";
  return format(d, "EEE d MMM");
}

/**
 * Chat history (2 Dec 2026): this client's chats with Blip, newest first (title, date), plus "New chat".
 * Opened from the history icon in the chat header; like the Versions drawer, a full-screen sheet on phones.
 * Private chats (3 Dec): only yours. 4 Dec: each row's ⋯ menu (always visible) renames or deletes it.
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
  const chats = useChats(open ? clientId : undefined, 100);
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
                  <span className="min-w-0 flex-1 truncate text-body-sm">
                    {c.title || "Untitled chat"}
                  </span>
                  <span className="shrink-0 mono-label text-muted">
                    {current ? "Open" : when(c.updated_at)}
                  </span>
                </Link>
                <ChatMenu chat={c} clientId={clientId} currentId={currentId} onLeave={onClose} />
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
    </Drawer>
  );
}

import { formatDistanceToNowStrict } from "date-fns";
import { Link } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useClient, useClientPath } from "../../lib/useClient";
import { useChats } from "./chat-api";
import { ChatMenu } from "./ChatMenu";

/** "See all" from 19m's Recent list: this client's chats with Blip, newest first (2 Dec 2026). */
export function BlipChatsPage() {
  const client = useClient();
  const path = useClientPath();
  const chats = useChats(client.data?.id, 100);
  const short = client.data?.short_name?.trim() || client.data?.name || "";
  return (
    <>
      <PageHeader
        title="Chats with Blip"
        crumbs={["Studio", "Chats"]}
        description={short ? `Your chats with Blip for ${short}. Only you see them.` : undefined}
      />
      {chats.isError ? (
        <LoadError title="Couldn’t load the chats" onRetry={() => void chats.refetch()} />
      ) : chats.isPending ? (
        <div aria-busy="true" aria-label="Loading the chats" className="flex flex-col gap-2">
          <SkeletonCard className="h-14" />
          <SkeletonCard className="h-14" />
        </div>
      ) : chats.data.length ? (
        <ul className="rounded-card border border-line bg-surface px-4">
          {chats.data.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-1 border-t border-line first:border-t-0"
            >
              <Link
                to={path(`/studio/chat/${c.id}`)}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-3 hover:bg-soft"
              >
                <span className="min-w-0 flex-1 truncate text-body">
                  {c.title || "Untitled chat"}
                </span>
                <span className="shrink-0 mono-label text-muted">
                  {formatDistanceToNowStrict(new Date(c.updated_at), { addSuffix: true })}
                </span>
              </Link>
              <ChatMenu chat={c} clientId={client.data?.id} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          label="Studio"
          title="No chats yet"
          text="Start one in Studio: describe a post and Blip makes 4 options."
        />
      )}
    </>
  );
}

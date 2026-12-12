// Duplicate clients (4 Dec 2026; no Figma frame yet: catch-up). Add client (Website, By hand, Review) and
// Edit brand share these:
// • SiteTakenNote: the website already belongs to a client. Active → "Open {client}"; archived → "Restore
//   {client}" (keeps its posts, ideas and calendar). It blocks: one client per website (the database agrees).
// • SimilarNameNote: a client with the same or a very similar name but another website. Soft: "Continue
//   anyway" carries on.
import { Link } from "react-router";
import { clientPath, type ClientSummary } from "../../lib/client-path";
import { useRestoreClient } from "./useRestoreClient";

export type ClientOwner = Pick<ClientSummary, "id" | "slug" | "name" | "archived_at">;

/** "Open Acme Studio" (active) or "Restore Acme Studio" (archived). */
function OwnerAction({ client, onLeave }: { client: ClientOwner; onLeave?: () => void }) {
  const { restore, pendingId, failed } = useRestoreClient(onLeave);
  if (!client.archived_at)
    return (
      <Link
        to={clientPath(client.slug, "/overview")}
        onClick={onLeave}
        className="inline-flex min-h-11 items-center font-medium text-blue hover:underline md:min-h-0"
      >
        Open {client.name}
      </Link>
    );
  return (
    <>
      {failed && <span>Couldn’t restore it. Please try again. </span>}
      <button
        type="button"
        onClick={() => restore(client)}
        disabled={!!pendingId}
        className="inline-flex min-h-11 items-center font-medium text-blue hover:underline disabled:opacity-40 md:min-h-0"
      >
        {pendingId ? "Restoring…" : `Restore ${client.name}`}
      </button>
    </>
  );
}

/** The website is taken: who has it, and the way to them. */
export function SiteTakenNote({
  client,
  host,
  onLeave,
  id,
  className = "",
}: {
  client: ClientOwner;
  host: string;
  /** Leaving Add client (Open / Restore): forget the half-done flow. */
  onLeave?: () => void;
  id?: string;
  className?: string;
}) {
  const what = client.archived_at
    ? `${client.name} (archived) already uses ${host}. Restore it to keep its posts and ideas.`
    : `${client.name} already uses ${host}.`;
  return (
    <p id={id} role="alert" className={`text-small text-spark-text ${className}`}>
      {what} <OwnerAction client={client} onLeave={onLeave} />
    </p>
  );
}

/** "A client called X already exists. Is this the same?" · Open / Restore X · Continue anyway. */
export function SimilarNameNote({
  client,
  onContinue,
  onLeave,
  className = "",
}: {
  client: ClientOwner;
  onContinue: () => void;
  onLeave?: () => void;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={`flex flex-col gap-1 rounded-tile bg-soft px-3 py-2 text-small ${className}`}
    >
      <span>
        A client called {client.name}
        {client.archived_at ? " (archived)" : ""} already exists. Is this the same?
      </span>
      <span className="flex flex-wrap items-center gap-x-4">
        <OwnerAction client={client} onLeave={onLeave} />
        <button
          type="button"
          onClick={onContinue}
          className="inline-flex min-h-11 items-center font-medium text-ink hover:underline md:min-h-0"
        >
          Continue anyway
        </button>
      </span>
    </div>
  );
}

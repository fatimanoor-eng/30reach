import { RefreshCw } from "lucide-react";
import { useToast } from "../../components/toast-context";
import { fetchLogoMessage, useFetchLogoAgain } from "./clients-api";

/**
 * "Fetch logo again" (logo fix, 2 Dec): reads the client's homepage again for its logo, no rescan and no
 * credits. Brand page (Photos & assets, Edit look › Logos) and Client settings (Edit brand).
 */
export function FetchLogoButton({
  clientId,
  className = "",
}: {
  clientId: string;
  className?: string;
}) {
  const fetchLogo = useFetchLogoAgain(clientId);
  const toast = useToast();
  return (
    <button
      type="button"
      disabled={fetchLogo.isPending}
      onClick={() =>
        fetchLogo.mutate(undefined, {
          onSuccess: (r) => {
            const m = fetchLogoMessage(r);
            toast.show({ ...m, pose: r.status === "ok" ? "success" : "error" });
          },
          onError: (e) =>
            toast.show({
              title:
                e instanceof Error && e.message === "no_website"
                  ? "Add their website first"
                  : "Couldn’t fetch the logo. Try again.",
              pose: "error",
            }),
        })
      }
      className={`inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-muted hover:text-ink disabled:opacity-40 md:min-h-8 ${className}`}
    >
      <RefreshCw
        size={14}
        aria-hidden="true"
        className={fetchLogo.isPending ? "animate-spin motion-reduce:animate-none" : ""}
      />
      {fetchLogo.isPending ? "Fetching…" : "Fetch logo again"}
    </button>
  );
}

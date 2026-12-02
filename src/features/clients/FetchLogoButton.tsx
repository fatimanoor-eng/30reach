import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { useToast } from "../../components/toast-context";
import { type FetchLogoResult, fetchLogoMessage, useFetchLogoAgain } from "./clients-api";

/**
 * "Fetch logo again" (logo fix, 2 Dec): reads the client's homepage again for its logo, then the profile
 * picture the brand scan kept; no rescan and no credits. When neither works, "Try with Firecrawl · ~1
 * credit" appears beside it (not in the toast: on phones this sits in a drawer, which covers toasts) and
 * spends only when pressed. Brand page (Photos & assets, Edit look › Logos) and Client settings (Edit brand).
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
  const [offer, setOffer] = useState<number | null>(null);

  const run = (firecrawl: boolean) =>
    fetchLogo.mutate(firecrawl ? { firecrawl: true } : undefined, {
      onSuccess: (r: FetchLogoResult) => {
        setOffer(r.canScrape && !firecrawl ? (r.scrapeCredits ?? 1) : null);
        toast.show({ ...fetchLogoMessage(r), pose: r.status === "ok" ? "success" : "error" });
      },
      onError: (e) => {
        const code = e instanceof Error ? e.message : "";
        toast.show({
          title:
            code === "no_website"
              ? "Add their website first"
              : code === "low_credits"
                ? "Not enough Firecrawl credits left this month"
                : code === "rate_limited"
                  ? "Firecrawl is busy. Try again in a minute."
                  : "Couldn’t fetch the logo. Try again.",
          pose: "error",
        });
      },
    });

  const label = "inline-flex min-h-11 items-center gap-1.5 text-small font-medium md:min-h-8";
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-3 ${className}`}>
      <button
        type="button"
        disabled={fetchLogo.isPending}
        onClick={() => run(false)}
        className={`${label} text-muted hover:text-ink disabled:opacity-40`}
      >
        <RefreshCw
          size={14}
          aria-hidden="true"
          className={fetchLogo.isPending ? "animate-spin motion-reduce:animate-none" : ""}
        />
        {fetchLogo.isPending ? "Fetching…" : "Fetch logo again"}
      </button>
      {offer !== null && !fetchLogo.isPending && (
        <button
          type="button"
          onClick={() => run(true)}
          className={`${label} text-ink underline underline-offset-2`}
        >
          Try with Firecrawl · ~{offer} credit{offer === 1 ? "" : "s"}
        </button>
      )}
    </span>
  );
}

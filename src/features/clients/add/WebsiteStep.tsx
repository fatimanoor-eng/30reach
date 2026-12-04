import { Globe } from "lucide-react";
import { useId, useState } from "react";
import { BlipIdle } from "../../../components/blip/BlipPoses";
import { Button } from "../../../components/Button";
import { useQueryClient } from "@tanstack/react-query";
import { siteOwner } from "../../../lib/site-match";
import { clientForSite, invalidateClient } from "../clients-api";
import { SiteTakenNote, type ClientOwner } from "../DuplicateNotes";
import { clearFlow } from "./add-client-state";
import { DISCOVERY_COST } from "./add-client-rules";
import { KnownCompetitorsField } from "./KnownCompetitorsField";
import { siteHost } from "../../../lib/client-rules";
import { formatNumber } from "../../../lib/format";
import { useClients } from "../../../lib/useClient";
import { useCredits } from "../../../lib/useCredits";

/**
 * 15b / M14 Website: one big field (focused, URL keyboard; Enter / Go = Scan), the cost up front
 * ("ABOUT 15–18 FIRECRAWL CREDITS · 772 LEFT"; Discovery 2.0, was 10–12), and "No website? Add the details by hand". Invalid text
 * or a website another client uses never costs anything.
 *
 * Duplicate clients (4 Dec 2026): a website another client uses blocks, active ("Open {client}") or archived
 * ("Restore {client}"); the Demo client doesn't count. Checked as you type against the loaded list, then
 * again in the database when you press Scan (someone may have just added it), before any credits.
 */
export function WebsiteStep({
  initial,
  initialKnown = "",
  onScan,
  onManual,
}: {
  initial: string;
  /** Fix 2 Dec: "Know any competitors already?" kept after Back. */
  initialKnown?: string;
  onScan: (website: string, known: string) => void;
  onManual: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [known, setKnown] = useState(initialKnown);
  const [tried, setTried] = useState(false);
  const clients = useClients();
  const credits = useCredits();
  const fieldId = useId();
  const msgId = useId();
  const queryClient = useQueryClient();
  const host = siteHost(value);
  // What the database said at the last Scan press (the loaded list can be a few minutes old).
  const [fresh, setFresh] = useState<{ host: string; owner: ClientOwner } | null>(null);
  const [checking, setChecking] = useState(false);
  const takenBy: ClientOwner | null =
    siteOwner(clients.data ?? [], value) ?? (fresh && fresh.host === host ? fresh.owner : null);
  const invalid = value.trim() && !host;

  async function scan() {
    setTried(true);
    if (!host || takenBy || checking) return;
    setChecking(true);
    const owner = await clientForSite(`https://${host}`);
    setChecking(false);
    if (owner) {
      setFresh({ host, owner });
      invalidateClient(queryClient);
      return;
    }
    onScan(`https://${host}`, known.trim());
  }
  const left =
    credits.status === "ready" ? ` · ${formatNumber(credits.credits.remaining)} left` : "";

  return (
    <div className="mx-auto flex max-w-110 flex-col items-center px-4 py-8 text-center md:max-w-120 md:py-20">
      <BlipIdle className="h-auto w-24 md:w-28" />
      <h1 className="mt-6 text-title md:mt-8">Which client are we adding?</h1>
      <p className="mt-3 text-body-sm text-muted">
        Paste their website. Blip reads it, finds their social accounts and suggests competitors.
        You check everything before it’s saved.
      </p>
      <form
        noValidate
        className="mt-6 flex w-full flex-col gap-3 md:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void scan();
        }}
      >
        <label htmlFor={fieldId} className="sr-only">
          Website
        </label>
        <div
          className={`flex min-h-13 flex-1 items-center gap-2 rounded-control border-[1.5px] bg-surface px-3.5 ${
            (tried && invalid) || takenBy ? "border-spark" : "border-ink"
          }`}
        >
          <Globe size={18} aria-hidden="true" className="shrink-0 text-muted" />
          <input
            id={fieldId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="example.com"
            inputMode="url"
            enterKeyHint="go"
            autoCapitalize="none"
            autoComplete="url"
            spellCheck={false}
            autoFocus
            aria-invalid={(tried && !!invalid) || !!takenBy || undefined}
            aria-describedby={(tried && invalid) || takenBy ? msgId : undefined}
            className="min-w-0 flex-1 bg-transparent py-3 text-body outline-none placeholder:text-muted"
          />
        </div>
        <Button
          type="submit"
          disabled={!value.trim() || !!takenBy || checking}
          className="min-h-13 md:min-h-13"
        >
          Scan website
        </Button>
      </form>
      {takenBy && host ? (
        <SiteTakenNote
          id={msgId}
          client={takenBy}
          host={host}
          onLeave={clearFlow}
          className="mt-2 w-full text-left"
        />
      ) : tried && invalid ? (
        <p id={msgId} role="alert" className="mt-2 w-full text-left text-small text-spark-text">
          That doesn’t look like a website address.
        </p>
      ) : null}
      <KnownCompetitorsField
        className="mt-5"
        value={known}
        onChange={setKnown}
        onEnter={() => void scan()}
      />
      <p className="mt-4 mono-label text-muted">
        {DISCOVERY_COST}
        {left}
      </p>
      <button
        type="button"
        onClick={onManual}
        className="mt-3 inline-flex min-h-11 items-center text-small font-medium text-blue hover:underline md:min-h-8"
      >
        No website? Add the details by hand
      </button>
    </div>
  );
}

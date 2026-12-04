import { Globe } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router";
import { BlipIdle } from "../../../components/blip/BlipPoses";
import { Button } from "../../../components/Button";
import { clientPath } from "../../../lib/client-path";
import { ArchivedSiteNote } from "./ArchivedSiteNote";
import { siteHost } from "../../../lib/client-rules";
import { formatNumber } from "../../../lib/format";
import { useClients } from "../../../lib/useClient";
import { useCredits } from "../../../lib/useCredits";

/**
 * 15b / M14 Website: one big field (focused, URL keyboard; Enter / Go = Scan), the cost up front
 * ("ABOUT 15–18 FIRECRAWL CREDITS · 772 LEFT"; Discovery 2.0, was 10–12), and "No website? Add the details by hand". Invalid text
 * or a website another client uses never costs anything.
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
  const knownId = useId();
  const knownHint = useId();
  const [tried, setTried] = useState(false);
  const clients = useClients();
  const credits = useCredits();
  const fieldId = useId();
  const msgId = useId();
  const host = siteHost(value);
  // Only an active client's site blocks; an archived one's offers Restore (UI fixes, 25 Nov).
  const owners = host ? (clients.data ?? []).filter((c) => siteHost(c.website) === host) : [];
  const takenBy = owners.find((c) => !c.archived_at);
  const archivedOwner = takenBy ? undefined : owners.find((c) => c.archived_at);
  const invalid = value.trim() && !host;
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
          setTried(true);
          if (host && !takenBy) onScan(`https://${host}`, known.trim());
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
          disabled={!value.trim() || !!takenBy}
          className="min-h-13 md:min-h-13"
        >
          Scan website
        </Button>
      </form>
      {(tried && invalid) || takenBy ? (
        <p id={msgId} role="alert" className="mt-2 w-full text-left text-small text-spark-text">
          {takenBy ? (
            <>
              {takenBy.name} already uses {host} ·{" "}
              <Link to={clientPath(takenBy.slug, "/overview")} className="font-medium underline">
                Open it
              </Link>
            </>
          ) : (
            "That doesn’t look like a website address."
          )}
        </p>
      ) : archivedOwner && host ? (
        <ArchivedSiteNote client={archivedOwner} host={host} className="mt-2 w-full text-left" />
      ) : null}
      <div className="mt-5 w-full text-left">
        <label htmlFor={knownId} className="mb-2 block mono-label text-muted">
          Know any competitors already? (optional)
        </label>
        <input
          id={knownId}
          value={known}
          onChange={(e) => setKnown(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && host && !takenBy) onScan(`https://${host}`, known.trim());
          }}
          placeholder="e.g. a brand name or website"
          aria-describedby={knownHint}
          autoCapitalize="none"
          spellCheck={false}
          maxLength={400}
          className="min-h-11 w-full rounded-control border border-line bg-surface px-3.5 text-body outline-none placeholder:text-muted focus:border-ink"
        />
        <p id={knownHint} className="mt-1.5 text-small text-muted">
          Names or websites, separated by commas. Blip starts from these.
        </p>
      </div>
      <p className="mt-4 mono-label text-muted">About 15–18 Firecrawl credits{left}</p>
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

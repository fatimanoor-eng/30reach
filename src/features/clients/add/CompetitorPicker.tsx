import { ArrowUpRight, Globe, Plus } from "lucide-react";
import { useId, useState, type ComponentType } from "react";
import { Button } from "../../../components/Button";
import { Checkbox } from "../../../components/Checkbox";
import {
  FacebookIcon,
  InstagramIcon,
  LinkedInIcon,
  PinterestIcon,
  TikTokIcon,
  XIcon,
  YouTubeIcon,
} from "../../../components/icons/BrandIcons";
import { TextField } from "../../../components/TextField";
import { normaliseWebsite, siteHost } from "../../../lib/client-rules";
import type { Platform } from "../../../lib/platforms";
import { MQ_TABLET_UP, useMediaQuery } from "../../../lib/useMediaQuery";
import { suggestInitials } from "../../competitors/competitor-rules";
import { lookAlikeNote } from "../../competitors/look-alike";
import { ACCOUNT_PLACEHOLDER, parseAccount } from "./account-input";
import {
  competitorMeta,
  type CompetitorDraft,
  type FoundPlatform,
  isSupported,
  noAccountsFound,
  PLATFORM_LABEL,
} from "./add-client-rules";
import { followersLabel } from "./followers-label";

/*
 * The competitor suggestions list (15d Review, Discovery 2.0): Closest rivals and Big in your space, a tick
 * per row, "No accounts found · add", and "Add another competitor" (smart add, or by hand). Shared by Add
 * client's Review step and Competitors › Find competitors (4 Dec), so both look and behave the same.
 */

type IconC = ComponentType<{ size?: number | string; className?: string }>;
export const FOUND_PLATFORM_ICON: Record<FoundPlatform, IconC> = {
  instagram: InstagramIcon,
  tiktok: TikTokIcon,
  linkedin: LinkedInIcon,
  facebook: FacebookIcon,
  x: XIcon,
  youtube: YouTubeIcon,
  pinterest: PinterestIcon,
  threads: Globe,
};

/** What Review needs from the page for competitors (Discovery 2.0): reading a row's site, finding a brand. */
export type CompetitorActions = {
  /** Read an unscanned row's home page (1 credit): accounts + logo. */
  onRead: (key: string) => void;
  /** Smart add: a name (≈ 3 credits) or a website (1) → a ticked row. */
  onFind: (query: string) => Promise<"added" | "not_found" | "failed" | "duplicate">;
};

export function CompetitorPicker({
  competitors,
  onChange,
  platforms,
  tried,
  actions,
}: {
  competitors: CompetitorDraft[];
  onChange: (competitors: CompetitorDraft[]) => void;
  /** Platforms a competitor's account fields offer (the ones the client tracks). */
  platforms: Platform[];
  tried: boolean;
  actions: CompetitorActions;
}) {
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const [adding, setAdding] = useState(false);
  const rivalsId = useId();
  const bigId = useId();
  const update = (c: CompetitorDraft, patch: Partial<CompetitorDraft>) =>
    onChange(competitors.map((x) => (x.key === c.key ? { ...x, ...patch } : x)));
  const tick = (c: CompetitorDraft, on: boolean) => {
    update(c, { ticked: on });
    // Not read yet (a lower rival, or Big in your space): read its site now, once (1 credit).
    if (on && c.scanned === false && !c.scanning) actions.onRead(c.key);
  };
  const rivals = competitors.filter((c) => c.group !== "big");
  const big = competitors.filter((c) => c.group === "big");
  const row = (c: CompetitorDraft) => (
    <CompetitorRow
      key={c.key}
      c={c}
      platforms={platforms}
      tabletUp={tabletUp}
      tried={tried}
      update={update}
      tick={tick}
    />
  );
  return (
    <>
      {rivals.length > 0 && (
        <section aria-labelledby={rivalsId}>
          {big.length > 0 && (
            <h3 id={rivalsId} className="pt-1 pb-1 ui-label text-muted">
              Closest rivals
            </h3>
          )}
          <ul aria-label="Closest rivals">{rivals.map(row)}</ul>
        </section>
      )}
      {big.length > 0 && (
        <section aria-labelledby={bigId} className="mt-3 border-t border-line pt-3">
          <h3 id={bigId} className="ui-label text-muted">
            Big in your space
          </h3>
          <p className="mt-1 mb-1 text-small text-muted">
            Less alike, but strong on social. Off unless you tick them.
          </p>
          <ul aria-label="Big in your space">{big.map(row)}</ul>
        </section>
      )}
      {adding ? (
        <AddCompetitorRow
          onCancel={() => setAdding(false)}
          onFind={actions.onFind}
          onAdded={() => setAdding(false)}
          onAdd={(c) => {
            onChange([...competitors, c]);
            setAdding(false);
          }}
          platforms={platforms}
          taken={competitors.map((c) => c.domain)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-1 inline-flex min-h-11 items-center gap-2 text-body-sm text-blue hover:underline md:min-h-8"
        >
          <Plus size={16} aria-hidden="true" />
          Add another competitor
        </button>
      )}
    </>
  );
}

/** A competitor's mark: its logo when the scan found a square one, else initials. */
function CompetitorMark({ c }: { c: Pick<CompetitorDraft, "name" | "logoUrl"> }) {
  const [broken, setBroken] = useState(false);
  if (c.logoUrl && !broken)
    return (
      <img
        src={c.logoUrl}
        alt=""
        onError={() => setBroken(true)}
        className="size-8 shrink-0 rounded-full border border-line bg-surface object-contain"
      />
    );
  return (
    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-soft text-label font-medium">
      {suggestInitials(c.name.replace(/(^|\s)[^\p{L}\p{N}\s]+(?=\s|$)/gu, " "))}
    </span>
  );
}

function CompetitorRow({
  c,
  platforms,
  tabletUp,
  tried,
  update,
  tick,
}: {
  c: CompetitorDraft;
  platforms: Platform[];
  tabletUp: boolean;
  tried: boolean;
  update: (c: CompetitorDraft, patch: Partial<CompetitorDraft>) => void;
  tick: (c: CompetitorDraft, on: boolean) => void;
}) {
  const none = noAccountsFound(c);
  const second =
    c.group === "big"
      ? [c.followers ? followersLabel(c.followers.count) : null, tabletUp ? c.why : null]
      : [tabletUp ? c.why : null];
  const sub = second.filter(Boolean).join(" · ");
  const rest = c.manual ? "added by hand" : c.about;
  return (
    <li className="border-t border-line py-1.5 first:border-t-0">
      {/* UI polish 26 Nov: the whole row toggles; its link and "add" don't (they're their own controls). */}
      <label className="-mx-2 flex min-h-14 cursor-pointer items-center gap-3 rounded-control px-2 py-1.5 hover:bg-bg">
        <Checkbox
          size="lg"
          checked={c.ticked}
          onChange={(e) => tick(c, e.target.checked)}
          aria-label={`Track ${c.name}`}
        />
        <CompetitorMark c={c} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-sm">{c.name}</span>
          <span className="block truncate text-small text-muted">
            {c.website ? (
              <a
                href={c.website}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${c.domain} (opens in a new tab)`}
                className="-my-3.5 inline-flex min-h-11 items-center gap-0.5 py-3.5 hover:text-ink hover:underline md:my-0 md:min-h-0 md:py-0"
              >
                {c.domain}
                <ArrowUpRight size={12} aria-hidden="true" className="shrink-0" />
              </a>
            ) : (
              competitorMeta(c, { short: true })
            )}
            {tabletUp && rest ? ` · ${rest}` : ""}
          </span>
          {sub && <span className="block truncate text-small text-muted">{sub}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {c.scanning ? (
            <span className="text-small text-muted">Reading…</span>
          ) : none ? (
            <span className="text-small text-muted">
              {tabletUp ? "No accounts found" : "None found"} ·{" "}
              <button
                type="button"
                onClick={() => update(c, { ticked: true, adding: true })}
                className="-mx-2.5 inline-flex min-h-11 min-w-11 items-center justify-center px-2.5 font-medium text-blue hover:underline md:mx-0 md:min-h-0 md:min-w-0 md:px-0"
              >
                add
              </button>
            </span>
          ) : (
            c.accounts.map((a) => {
              const Icon = FOUND_PLATFORM_ICON[a.platform];
              return (
                <Icon
                  key={a.platform}
                  size={16}
                  className={isSupported(a.platform) ? "text-ink" : "text-line-strong"}
                />
              );
            })
          )}
        </span>
      </label>
      <span className="sr-only">
        {c.scanned === false
          ? "Site not read yet: ticking reads it (1 credit)"
          : c.accounts.length
            ? `Accounts: ${c.accounts.map((a) => PLATFORM_LABEL[a.platform]).join(", ")}`
            : "No social accounts found on their site"}
      </span>
      {c.ticked && none && (
        <AccountFields
          className="mt-2 pl-8"
          platforms={platforms}
          values={c.inputs}
          onChange={(p, v) => update(c, { inputs: { ...c.inputs, [p]: v } })}
          brand={{ name: c.name, website: c.website }}
          showErrors={tried}
          autoFocus={c.adding}
        />
      )}
    </li>
  );
}

/**
 * A competitor's account fields (26 Nov): one per platform the client tracks. The first two show; the rest
 * open with "+ N more platforms" (and stay open once something is typed in them). Format check + the soft
 * look-alike note.
 */
function AccountFields({
  platforms,
  values,
  onChange,
  brand,
  showErrors,
  autoFocus,
  className = "",
}: {
  platforms: Platform[];
  values: Partial<Record<Platform, string>>;
  onChange: (p: Platform, value: string) => void;
  brand: { name: string; website?: string | null };
  showErrors: boolean;
  autoFocus?: boolean;
  className?: string;
}) {
  const [all, setAll] = useState(false);
  const extra = platforms.slice(2);
  const open = all || extra.some((p) => values[p]?.trim());
  const shown = open ? platforms : platforms.slice(0, 2);
  return (
    <div className={className}>
      <div className="grid gap-3 md:grid-cols-2">
        {shown.map((p, i) => {
          const v = values[p] ?? "";
          const parsed = v.trim() ? parseAccount(p, v) : null;
          const note = parsed?.value ? lookAlikeNote(parsed.value, brand) : null;
          return (
            <TextField
              key={p}
              label={PLATFORM_LABEL[p]}
              value={v}
              onChange={(e) => onChange(p, e.target.value)}
              placeholder={ACCOUNT_PLACEHOLDER[p]}
              autoCapitalize="none"
              autoFocus={autoFocus && i === 0}
              tone={showErrors && parsed?.error ? "error" : "default"}
              message={showErrors && parsed?.error ? parsed.error : (note ?? undefined)}
            />
          );
        })}
      </div>
      {!open && extra.length > 0 && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-blue hover:underline md:min-h-8"
        >
          <Plus size={14} aria-hidden="true" />
          {extra.length} more {extra.length === 1 ? "platform" : "platforms"}
          <span className="sr-only">: {extra.map((p) => PLATFORM_LABEL[p]).join(", ")}</span>
        </button>
      )}
    </div>
  );
}

/**
 * "Add another competitor" (15d; Discovery 2.0 smart add): type a name or a website and Blip finds its
 * site, accounts and logo (a website ≈ 1 credit, a name ≈ 3). Not found, or "Add by hand instead": the
 * name + website / handles form (format checks as 07b, plus the look-alike note).
 */
function AddCompetitorRow({
  platforms,
  onAdd,
  onFind,
  onAdded,
  onCancel,
  taken,
}: {
  platforms: Platform[];
  onAdd: (c: CompetitorDraft) => void;
  onFind: CompetitorActions["onFind"];
  onAdded: () => void;
  onCancel: () => void;
  taken: string[];
}) {
  const [query, setQuery] = useState("");
  const [finding, setFinding] = useState(false);
  const [result, setResult] = useState<"not_found" | "failed" | "duplicate" | null>(null);
  const [byHand, setByHand] = useState(false);
  const isSite = !!siteHost(query) && /\./.test(query);
  if (byHand)
    return (
      <ManualCompetitorForm
        initialName={isSite ? "" : query.trim()}
        initialWebsite={isSite ? query.trim() : ""}
        notFound={result === "not_found"}
        platforms={platforms}
        onAdd={onAdd}
        onCancel={onCancel}
        taken={taken}
      />
    );
  return (
    <form
      className="mt-2 flex flex-col gap-3 border-t border-line pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!query.trim() || finding) return;
        setFinding(true);
        setResult(null);
        const r = await onFind(query.trim());
        setFinding(false);
        if (r === "added") onAdded();
        else if (r === "not_found") {
          setResult(r);
          setByHand(true);
        } else setResult(r);
      }}
    >
      <TextField
        label="Name or website"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="e.g. a brand name or website"
        autoCapitalize="none"
        autoFocus
        maxLength={80}
        message={
          result === "failed"
            ? "Couldn’t search just now. Try again, or add it by hand."
            : result === "duplicate"
              ? "Already in the list."
              : isSite
                ? "Blip reads their site for accounts and a logo · about 1 credit"
                : query.trim()
                  ? "Blip finds their site, accounts and logo · about 3 credits"
                  : undefined
        }
        tone={result === "failed" || result === "duplicate" ? "error" : "default"}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setByHand(true)}
          className="inline-flex min-h-11 items-center text-small font-medium text-blue hover:underline md:min-h-8"
        >
          Add by hand instead
        </button>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={!query.trim() || finding}>
            {finding ? "Finding…" : "Find"}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** The by-hand form: name + website or accounts (format only, 07b), with the look-alike note. */
function ManualCompetitorForm({
  initialName,
  initialWebsite,
  notFound,
  platforms,
  onAdd,
  onCancel,
  taken,
}: {
  initialName: string;
  initialWebsite: string;
  notFound: boolean;
  platforms: Platform[];
  onAdd: (c: CompetitorDraft) => void;
  onCancel: () => void;
  taken: string[];
}) {
  const [name, setName] = useState(initialName);
  const [website, setWebsite] = useState(initialWebsite);
  const [inputs, setInputs] = useState<Partial<Record<Platform, string>>>({});
  const [tried, setTried] = useState(false);
  const host = siteHost(website);
  const parsed = platforms
    .filter((p) => inputs[p]?.trim())
    .map((p) => [p, parseAccount(p, inputs[p]!)] as const);
  const websiteError =
    website.trim() && !host
      ? "That doesn’t look like a website address."
      : host && taken.includes(host)
        ? "Already in the list."
        : null;
  const accountError = parsed.some(([, r]) => r.error);
  const valid =
    name.trim() && !websiteError && !accountError && (host || parsed.some(([, r]) => r.value));
  return (
    <div className="mt-2 flex flex-col gap-3 border-t border-line pt-4">
      {notFound && (
        <p className="text-small text-muted">
          Blip couldn’t find {initialName ? `${initialName}’s` : "their"} site. Add it by hand.
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          autoFocus
        />
        <TextField
          label="Website"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          placeholder="example.com"
          inputMode="url"
          autoCapitalize="none"
          tone={websiteError ? "error" : "default"}
          message={websiteError ?? undefined}
        />
      </div>
      <AccountFields
        platforms={platforms}
        values={inputs}
        onChange={(p, v) => setInputs((x) => ({ ...x, [p]: v }))}
        brand={{ name, website: host }}
        showErrors
      />
      {tried && !valid && (
        <p role="alert" className="text-small text-spark-text">
          Add a name and a website or an account.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            setTried(true);
            if (!valid) return;
            const domain = host ?? `manual-${name.trim().toLowerCase().replace(/\s+/g, "-")}`;
            onAdd({
              key: domain,
              name: name.trim(),
              website: host ? normaliseWebsite(website)! : "",
              domain: host ?? "",
              about: "",
              // Page links for LinkedIn / Facebook; handles (or a YouTube channel id) for the rest.
              accounts: parsed
                .filter(([, r]) => r.value)
                .map(([p, r]) =>
                  p === "facebook" || p === "linkedin"
                    ? { platform: p, handle: null, url: r.value }
                    : { platform: p, handle: r.value, url: null },
                ),
              ticked: true,
              inputs: {},
              manual: true,
              group: "rival",
              scanned: true,
            });
          }}
        >
          Add
        </Button>
      </div>
    </div>
  );
}

/** Fix 2 Dec: competitors the team named whose website the search didn't find. Nothing when there are none. */
export function UnresolvedNote({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return (
    <p role="status" className="rounded-card bg-soft/60 px-4 py-3 text-small">
      Blip couldn’t find a website for {listOf(names)}. Use “Add another competitor” to look{" "}
      {names.length === 1 ? "it" : "them"} up.
    </p>
  );
}

/** "A", "A and B", "A, B and C". */
function listOf(names: readonly string[]): string {
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

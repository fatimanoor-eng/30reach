import { FetchLogoButton } from "./FetchLogoButton";
import { NameFields } from "../../components/NameFields";
import { aliasesText, parseAliases, shortNameValue } from "../../lib/names";
import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { SelectField } from "../../components/SelectField";
import { TextField } from "../../components/TextField";
import { ClientMark } from "../../app/ClientMark";
import { BIO_MAX, normaliseWebsite, siteHost } from "../../lib/client-rules";
import { COUNTRIES, countryName, LANGUAGES, languageName } from "../../lib/countries";
import { useClients } from "../../lib/useClient";
import { isSiteTaken, siteOwner } from "../../lib/site-match";
import {
  clientForSite,
  type ClientDetails,
  uploadLogo,
  uploadWordmark,
  useLogoUrl,
  useUpdateClient,
} from "./clients-api";
import { SiteTakenNote, type ClientOwner } from "./DuplicateNotes";

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Edit brand (16 "Edit brand" / M19): the Add client Review fields (15d) — name, what they do, website,
 * country, language, industry, logo, brand colour. The slug (URL) stays the same after a rename. A logo
 * is compressed before it's stored (CLAUDE.md rule 8). Drawer from 768 px, full screen on phones.
 *
 * Duplicate clients (4 Dec 2026): a website another client uses is refused, like Add client (Open / Restore
 * it; the Demo client doesn't count). The database's unique rule refuses it too if the list was stale.
 */
export function EditBrandDrawer({
  client,
  onClose,
}: {
  client: ClientDetails;
  onClose: () => void;
}) {
  const update = useUpdateClient(client.id);
  const clients = useClients();
  const [name, setName] = useState(client.name);
  const [shortName, setShortName] = useState(client.short_name ?? "");
  const [aliases, setAliases] = useState(aliasesText(client.aliases));
  const [description, setDescription] = useState(client.description ?? "");
  const [bio, setBio] = useState(client.bio ?? "");
  const [website, setWebsite] = useState(client.website?.replace(/^https?:\/\//, "") ?? "");
  const [country, setCountry] = useState(client.country);
  const [language, setLanguage] = useState(client.language);
  const [industry, setIndustry] = useState(client.industry ?? "");
  const [color, setColor] = useState(client.brand_color ?? "");
  const [logo, setLogo] = useState<{ file: File; url: string } | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  // Round E: the wide logo for the client's review page (optional).
  const [wordmark, setWordmark] = useState<{ file: File; url: string } | null>(null);
  const [removeWordmark, setRemoveWordmark] = useState(false);
  const savedWordmark = useLogoUrl(removeWordmark ? null : client.wordmark_path);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const descId = useId();
  const bioId = useId();
  const fileId = useId();
  const wordmarkId = useId();
  const wordmarkHint = useId();

  useEffect(() => () => (logo ? URL.revokeObjectURL(logo.url) : undefined), [logo]);
  useEffect(() => () => (wordmark ? URL.revokeObjectURL(wordmark.url) : undefined), [wordmark]);

  const host = siteHost(website);
  const websiteError = website.trim() && !host ? "That doesn’t look like a website address." : null;
  // Refused by the database at Save (another client took it since this list loaded).
  const [fresh, setFresh] = useState<{ host: string; owner: ClientOwner } | null>(null);
  const takenBy: ClientOwner | null =
    siteOwner(clients.data ?? [], website, client.id) ??
    (fresh && fresh.host === host ? fresh.owner : null);
  const colorError =
    color.trim() && !HEX.test(color.trim()) ? "Use a hex colour like #C8493F." : null;
  const canSave = !!name.trim() && !websiteError && !takenBy && !colorError && !busy;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      let logo_path = removeLogo ? null : client.logo_path;
      if (logo) logo_path = await uploadLogo(client.id, logo.file);
      let wordmark_path = removeWordmark ? null : client.wordmark_path;
      if (wordmark) wordmark_path = await uploadWordmark(client.id, wordmark.file);
      await update.mutateAsync({
        name: name.trim().slice(0, 80),
        short_name: shortNameValue(shortName, name),
        aliases: parseAliases(aliases, name, shortName),
        description: description.trim() || null,
        bio: bio.trim().slice(0, BIO_MAX) || null,
        website: website.trim() ? normaliseWebsite(website) : null,
        country,
        language,
        industry: industry.trim() || null,
        brand_color: color.trim() ? color.trim().toUpperCase() : null,
        logo_path,
        wordmark_path,
      });
      onClose();
    } catch (e) {
      setBusy(false);
      const owner =
        isSiteTaken(e) && host ? await clientForSite(`https://${host}`, client.id) : null;
      if (owner && host) return setFresh({ host, owner });
      setError(
        e instanceof Error && e.message === "too_big"
          ? "That logo is over 200 KB. Try a smaller file or a PNG."
          : "Couldn’t save. Please try again.",
      );
    }
  }

  const preview = {
    name: name || client.name,
    initials: client.initials,
    brand_color: HEX.test(color.trim()) ? color.trim() : null,
    logo_path: removeLogo || logo ? null : client.logo_path,
  };

  return (
    <Drawer
      open
      onClose={() => !busy && onClose()}
      title="Edit brand"
      description="Name, website and how the client looks in 30reach. The link to this client stays the same."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!canSave}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          {logo ? (
            <span className="inline-flex size-9 items-center justify-center overflow-hidden rounded-[7px] border border-line bg-white p-0.5">
              <img src={logo.url} alt="" className="size-full object-contain" />
            </span>
          ) : (
            <ClientMark client={preview} size="lg" />
          )}
          <label
            htmlFor={fileId}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line px-3 text-body-sm font-medium hover:bg-soft md:min-h-10"
          >
            <ImagePlus size={16} aria-hidden="true" />
            {client.logo_path || logo ? "Change logo" : "Add logo"}
          </label>
          <input
            id={fileId}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                setLogo({ file, url: URL.createObjectURL(file) });
                setRemoveLogo(false);
              }
              e.target.value = "";
            }}
          />
          {(client.logo_path || logo) && !removeLogo && (
            <button
              type="button"
              onClick={() => {
                setLogo(null);
                setRemoveLogo(true);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 text-small text-muted hover:text-ink md:min-h-8"
            >
              <Trash2 size={14} aria-hidden="true" />
              Remove
            </button>
          )}
          {client.website && !logo && <FetchLogoButton clientId={client.id} />}
        </div>

        <div>
          <p className="mb-2 ui-label text-muted">Wide logo</p>
          <div className="flex flex-wrap items-center gap-3">
            {wordmark || savedWordmark.data ? (
              <span className="inline-flex h-11 max-w-50 items-center rounded-control border border-line bg-white px-2.5">
                <img
                  src={wordmark?.url ?? savedWordmark.data}
                  alt="Wide logo"
                  className="h-6 w-auto max-w-full object-contain"
                />
              </span>
            ) : null}
            <label
              htmlFor={wordmarkId}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line px-3 text-body-sm font-medium hover:bg-soft md:min-h-10"
            >
              <ImagePlus size={16} aria-hidden="true" />
              {(client.wordmark_path && !removeWordmark) || wordmark
                ? "Change wide logo"
                : "Add wide logo"}
            </label>
            <input
              id={wordmarkId}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              aria-describedby={wordmarkHint}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setWordmark({ file, url: URL.createObjectURL(file) });
                  setRemoveWordmark(false);
                }
                e.target.value = "";
              }}
            />
            {((client.wordmark_path && !removeWordmark) || wordmark) && (
              <button
                type="button"
                onClick={() => {
                  setWordmark(null);
                  setRemoveWordmark(true);
                }}
                className="inline-flex min-h-11 items-center gap-1.5 text-small text-muted hover:text-ink md:min-h-8"
              >
                <Trash2 size={14} aria-hidden="true" />
                Remove
                <span className="sr-only"> the wide logo</span>
              </button>
            )}
          </div>
          <p id={wordmarkHint} className="mt-1.5 text-small text-muted">
            Optional. Shown at the top of the client’s review page. Without one, it shows the logo
            and name.
          </p>
        </div>

        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          message={name.trim() ? undefined : "A name is needed."}
          tone={name.trim() ? "default" : "error"}
        />
        <NameFields
          shortName={shortName}
          aliases={aliases}
          onShortName={setShortName}
          onAliases={setAliases}
        />
        <div>
          <label htmlFor={descId} className="mb-2 block ui-label text-muted">
            What they do
          </label>
          <textarea
            id={descId}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={400}
            className="[field-sizing:content] min-h-20 w-full resize-none rounded-control border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-ink"
          />
        </div>
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <label htmlFor={bioId} className="ui-label text-muted">
              Bio
            </label>
            <span aria-hidden="true" className="ui-label text-muted">
              {Array.from(bio).length} / {BIO_MAX}
            </span>
          </div>
          <textarea
            id={bioId}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={2}
            maxLength={BIO_MAX}
            aria-describedby={`${bioId}-hint`}
            className="[field-sizing:content] min-h-20 w-full resize-none rounded-control border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-ink"
          />
          <p id={`${bioId}-hint`} className="mt-1.5 text-small text-muted">
            Shown on the profile previews in Review, cut to each platform’s limit.
          </p>
        </div>
        <TextField
          label="Website"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          placeholder="example.com"
          inputMode="url"
          tone={websiteError || takenBy ? "error" : "default"}
          message={websiteError ?? undefined}
        />
        {takenBy && host && !websiteError && (
          <SiteTakenNote client={takenBy} host={host} className="-mt-3" />
        )}
        <div className="grid gap-5 md:grid-cols-2">
          <SelectField
            label="Country"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            options={[...COUNTRIES]
              .map((c) => ({ value: c, label: countryName(c) }))
              .sort((a, b) => a.label.localeCompare(b.label))}
          />
          <SelectField
            label="Language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            options={LANGUAGES.map((l) => ({ value: l, label: languageName(l) }))}
          />
        </div>
        <TextField
          label="Industry"
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          placeholder="e.g. skincare, car detailing"
          maxLength={80}
        />
        <div>
          <TextField
            label="Brand colour"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            placeholder="#RRGGBB · empty = initials on ink"
            maxLength={7}
            tone={colorError ? "error" : "default"}
            message={colorError ?? "Black or white brand colours show the initials on ink."}
            icon={
              <input
                type="color"
                aria-label="Pick a brand colour"
                value={HEX.test(color.trim()) ? color.trim() : "#0b0b0c"}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
                className="size-6 cursor-pointer rounded-[4px] border-0 bg-transparent p-0"
              />
            }
          />
        </div>
        {error && (
          <p role="alert" className="text-small text-spark-text">
            {error}
          </p>
        )}
      </div>
    </Drawer>
  );
}

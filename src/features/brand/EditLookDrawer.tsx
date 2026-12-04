import { FetchLogoButton } from "../clients/FetchLogoButton";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { SelectField } from "../../components/SelectField";
import { ImageCompressionError } from "../ideas/compress-image";
import {
  type BrandAsset,
  BrandError,
  MAX_LOGOS,
  useAddAsset,
  useAssetUrls,
  useRemoveAsset,
  useSaveBrand,
} from "./brand-api";
import {
  type Brand,
  type BrandFont,
  type BrandFonts,
  cleanPalette,
  colorOf,
  contrastNote,
  lookProblem,
  normalizeHex,
  type PaletteRole,
  ROLES,
} from "./brand-rules";
import { FONT_LIBRARY, WEIGHT_NAMES, libraryFont } from "./fonts";

/**
 * 18e Edit look: logos, colours with a live contrast check (each colour against the background), fonts.
 * Logos save as soon as they're added or removed; colours and fonts save with "Save look" (confirming the
 * look). Drawer from 768 px, full screen on phones.
 */
export function EditLookDrawer({
  open,
  onClose,
  clientId,
  brand,
  logos,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
  brand: Brand | null;
  logos: BrandAsset[];
}) {
  const save = useSaveBrand(clientId);
  const [hex, setHex] = useState<Record<PaletteRole, string>>(
    () =>
      Object.fromEntries(
        ROLES.map(({ role }) => [role, colorOf(brand?.palette ?? [], role) ?? ""]),
      ) as Record<PaletteRole, string>,
  );
  const [fonts, setFonts] = useState<Partial<BrandFonts>>(brand?.fonts ?? {});
  const [error, setError] = useState<string | null>(null);

  const palette = cleanPalette(ROLES.map(({ role }) => ({ role, hex: hex[role] })));
  const bad = ROLES.filter(({ role }) => hex[role].trim() && !normalizeHex(hex[role]));
  const problem = bad.length
    ? `Use a hex colour like #F2684F for ${bad.map((r) => r.label.toLowerCase()).join(" and ")}.`
    : lookProblem(palette, fonts);
  const bg = colorOf(palette, "bg");

  async function submit() {
    if (problem) return;
    setError(null);
    try {
      await save.mutateAsync({
        part: "look",
        // Saving the look is picking the fonts: a scanned font's "isn't free" note goes (18g).
        value: {
          palette,
          fonts: {
            heading: keepFile(fonts.heading!),
            body: keepFile(fonts.body!),
          } satisfies BrandFonts,
        },
      });
      onClose();
    } catch {
      setError("Couldn’t save the look. Please try again.");
    }
  }

  return (
    <Drawer
      open={open}
      onClose={() => !save.isPending && onClose()}
      title="Edit look"
      footer={
        <div className="flex flex-col gap-2">
          {(error || (problem && !bad.length && palette.length > 0)) && (
            <p role="alert" className="text-small text-spark-text">
              {error ?? problem}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={!!problem || save.isPending}>
              {save.isPending ? "Saving…" : "Save look"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-7">
        <LogosField clientId={clientId} logos={logos} />

        <section aria-labelledby="look-colours">
          <h3 id="look-colours" className="mb-3 mono-label text-muted">
            Colours
          </h3>
          <ul className="flex flex-col gap-2">
            {ROLES.map(({ role, label, required }) => {
              const value = normalizeHex(hex[role]);
              const note = value && bg ? roleContrast(role, value, bg) : null;
              const invalid = !!hex[role].trim() && !value;
              return (
                <li key={role} className="flex min-h-12 items-center gap-3">
                  <label className="relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-control border border-line">
                    <span
                      aria-hidden="true"
                      className={`absolute inset-0 ${value ? "" : "bg-[repeating-linear-gradient(45deg,var(--color-soft)_0_4px,var(--color-surface)_4px_8px)]"}`}
                      style={value ? { background: value } : undefined}
                    />
                    <input
                      type="color"
                      aria-label={`Pick the ${label.toLowerCase()} colour`}
                      value={(value ?? "#FFFFFF").toLowerCase()}
                      onChange={(e) =>
                        setHex((h) => ({ ...h, [role]: e.target.value.toUpperCase() }))
                      }
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                  </label>
                  <span className="w-24 shrink-0 text-body-sm">{label}</span>
                  <input
                    type="text"
                    aria-label={`${label} colour, hex`}
                    aria-invalid={invalid || undefined}
                    value={hex[role]}
                    placeholder={required ? "#RRGGBB" : "Not used"}
                    maxLength={7}
                    onChange={(e) => setHex((h) => ({ ...h, [role]: e.target.value }))}
                    onBlur={() => value && setHex((h) => ({ ...h, [role]: value }))}
                    className={`h-10 w-26 rounded-control border bg-surface px-2.5 font-mono text-small uppercase outline-none focus:border-ink ${invalid ? "border-spark-text" : "border-line"}`}
                  />
                  {note && (
                    <span
                      className={`ml-auto text-right text-small ${note.tone === "bad" ? "text-spark-text" : "text-muted"}`}
                    >
                      {note.text}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="look-fonts" className="flex flex-col gap-4">
          <h3 id="look-fonts" className="mono-label text-muted">
            Fonts
          </h3>
          <FontRow
            label="Headings"
            value={fonts.heading}
            onChange={(heading) => setFonts((f) => ({ ...f, heading }))}
          />
          <FontRow
            label="Body"
            value={fonts.body}
            onChange={(body) => setFonts((f) => ({ ...f, body }))}
          />
          <p className="text-small text-muted">
            Free Google Fonts, so Studio can use them in every post.
          </p>
        </section>
      </div>
    </Drawer>
  );
}

/** Family + weight, and an uploaded font's file while that family is kept (18j). */
const keepFile = (f: BrandFont): BrandFont => ({
  family: f.family,
  weight: f.weight,
  ...(f.file ? { file: f.file } : {}),
});

/** Family + weight. A family outside the list (e.g. from a scan) stays selectable. */
function FontRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: BrandFont | undefined;
  onChange: (f: BrandFont) => void;
}) {
  const lib = libraryFont(value?.family);
  const weights = lib?.weights ?? (value ? [value.weight] : [400]);
  const families = [
    ...(value && !lib ? [{ value: value.family, label: value.family }] : []),
    ...FONT_LIBRARY.map((f) => ({ value: f.family, label: f.family })).sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
  ];
  return (
    <div className="grid grid-cols-[1fr_8.5rem] gap-2 md:grid-cols-[5rem_1fr_8.5rem] md:items-center md:gap-3">
      <span className="col-span-2 text-body-sm md:col-span-1">{label}</span>
      <SelectField
        label={`${label} font`}
        hideLabel
        value={value?.family ?? ""}
        onChange={(e) => {
          const next = libraryFont(e.target.value);
          const weight =
            next && value && next.weights.includes(value.weight)
              ? value.weight
              : next?.weights.includes(label === "Body" ? 400 : 500)
                ? label === "Body"
                  ? 400
                  : 500
                : (next?.weights[0] ?? 400);
          onChange({ family: e.target.value, weight });
        }}
        options={[...(value ? [] : [{ value: "", label: "Pick a font" }]), ...families]}
      />
      <SelectField
        label={`${label} weight`}
        hideLabel
        value={String(value?.weight ?? 400)}
        disabled={!value || weights.length < 2}
        onChange={(e) => value && onChange({ ...value, weight: Number(e.target.value) })}
        options={weights.map((w) => ({ value: String(w), label: WEIGHT_NAMES[w] ?? String(w) }))}
      />
    </div>
  );
}

/** Logos: up to 3, each removable; "+ Upload" (PNG / JPEG / WebP / SVG, ≤ 200 KB after compression). */
function LogosField({ clientId, logos }: { clientId: string; logos: BrandAsset[] }) {
  const add = useAddAsset(clientId);
  const remove = useRemoveAsset(clientId);
  const urls = useAssetUrls(logos);
  const [error, setError] = useState<string | null>(null);
  const fileId = useId();
  return (
    <section aria-labelledby="look-logos">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id="look-logos" className="mono-label text-muted">
          Logos
        </h3>
        <FetchLogoButton clientId={clientId} />
      </div>
      <ul className="flex flex-wrap gap-3">
        {logos.map((logo, i) => (
          <li key={logo.id} className="group relative">
            <span className="flex h-16 w-21 items-center justify-center overflow-hidden rounded-control border border-line bg-soft p-2">
              {urls.data?.get(logo.path) && (
                <img
                  src={urls.data.get(logo.path)}
                  alt={`Logo ${i + 1}`}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </span>
            <button
              type="button"
              aria-label={`Remove logo ${i + 1}`}
              disabled={remove.isPending}
              onClick={() => {
                setError(null);
                remove.mutate(logo, { onError: () => setError("Couldn’t remove that logo.") });
              }}
              className="absolute -top-2 -right-2 inline-flex size-7 items-center justify-center rounded-full border border-line bg-surface text-muted hover:text-ink"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
        {logos.length < MAX_LOGOS && (
          <li>
            <label
              htmlFor={fileId}
              className="flex h-16 w-21 cursor-pointer items-center justify-center gap-1 rounded-control border border-dashed border-line-dash text-small text-muted hover:text-ink"
            >
              <Plus size={14} aria-hidden="true" />
              {add.isPending ? "Adding…" : "Upload"}
            </label>
            <input
              id={fileId}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="sr-only"
              disabled={add.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setError(null);
                add.mutate(
                  { kind: "logo", file },
                  {
                    onError: (err) =>
                      setError(
                        err instanceof BrandError && err.code === "too_many_logos"
                          ? "Up to 3 logos. Remove one first."
                          : err instanceof Error && err.message === "too_big"
                            ? "That SVG is over 200 KB. Try a smaller file or a PNG."
                            : err instanceof ImageCompressionError
                              ? err.message
                              : "Couldn’t add that logo. Please try again.",
                      ),
                  },
                );
              }}
            />
          </li>
        )}
      </ul>
      {error ? (
        <p role="alert" className="mt-2 text-small text-spark-text">
          {error}
        </p>
      ) : (
        <p className="mt-2 text-small text-muted">Logos save as soon as you add or remove them.</p>
      )}
    </section>
  );
}

/**
 * The live check beside a colour (18e shows it on Accent: "AA on cream ✓"). Text must read on the background
 * (red when it doesn't). Accent is often used for small text and bars: a calm note. Primary and Extra are
 * fills behind their own text, so they get no note here (Studio checks every text it draws, S3).
 */
function roleContrast(
  role: PaletteRole,
  hex: string,
  bg: string,
): { text: string; tone: "ok" | "bad" } | null {
  if (role !== "text" && role !== "accent") return null;
  const note = contrastNote(hex, bg);
  if (note.level === "aa") return { text: note.text, tone: "ok" };
  if (role === "text") return { text: "Hard to read on background", tone: "bad" };
  return { text: note.level === "large" ? "Large text only" : "For shapes, not text", tone: "ok" };
}

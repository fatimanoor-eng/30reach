// Brand fonts (B1; decision 1 Dec: fetched from Google Fonts at render time, cached by the browser). The
// app's own fonts stay self-hosted (CLAUDE.md); these are the client's fonts for previews and posts.
// Studio and exports must wait for `loadBrandFonts` before drawing (B1 previews wait too, ≤ 4 s).
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import type { BrandFont } from "./brand-rules";

export type FontCategory = "sans" | "serif" | "display";
/** `weights`: the ones offered in Edit look. Single-style families have only 400. */
export type LibraryFont = { family: string; category: FontCategory; weights: number[] };

const STANDARD = [400, 500, 600, 700];
const ONLY_REGULAR = [400];

/**
 * Free Google Fonts offered in Edit look (and, in B2, the closest-match list for a scanned font).
 * Every family here serves 400–700 except the single-style ones. Sorted by category, then name.
 */
export const FONT_LIBRARY: LibraryFont[] = [
  ...[
    "Albert Sans",
    "Archivo",
    "DM Sans",
    "Figtree",
    "Hanken Grotesk",
    "IBM Plex Sans",
    "Inter",
    "Inter Tight",
    "Karla",
    "Lexend",
    "Manrope",
    "Montserrat",
    "Nunito Sans",
    "Open Sans",
    "Outfit",
    "Plus Jakarta Sans",
    "Poppins",
    "Public Sans",
    "Rubik",
    "Sora",
    "Source Sans 3",
    "Space Grotesk",
    "Urbanist",
    "Work Sans",
  ].map((family) => ({ family, category: "sans" as const, weights: STANDARD })),
  ...[
    "Cormorant Garamond",
    "EB Garamond",
    "Fraunces",
    "Lora",
    "Newsreader",
    "Playfair Display",
    "Source Serif 4",
  ].map((family) => ({ family, category: "serif" as const, weights: STANDARD })),
  ...["DM Serif Display", "Instrument Serif", "Young Serif"].map((family) => ({
    family,
    category: "serif" as const,
    weights: ONLY_REGULAR,
  })),
  ...["Bricolage Grotesque", "Syne", "Unbounded"].map((family) => ({
    family,
    category: "display" as const,
    weights: STANDARD,
  })),
  ...["Abril Fatface", "Anton", "Archivo Black", "Bebas Neue"].map((family) => ({
    family,
    category: "display" as const,
    weights: ONLY_REGULAR,
  })),
];

export const WEIGHT_NAMES: Record<number, string> = {
  100: "Thin",
  200: "ExtraLight",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "SemiBold",
  700: "Bold",
  800: "ExtraBold",
  900: "Black",
};

export const libraryFont = (family: string | undefined) =>
  FONT_LIBRARY.find((f) => f.family === family);

/** "Fraunces · Medium" (18e). */
export const fontLabel = (f: BrandFont | undefined) =>
  f ? `${f.family} · ${WEIGHT_NAMES[f.weight] ?? f.weight}` : "";

/** CSS fallback after the brand font: serif families fall back to serif, the rest to sans-serif. */
export function fontStack(family: string | undefined): string {
  const generic = libraryFont(family)?.category === "serif" ? "serif" : "sans-serif";
  return family ? `"${family}", ${generic}` : generic;
}

/** Only real family names reach a URL or a CSS string (the database allows the same characters). */
export const safeFamily = (family: string) => /^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$/.test(family);

/**
 * Google Fonts CSS2 URL for these fonts, one family per `family=` with its weights merged and sorted.
 * Only the weights asked for are downloaded. Unsafe names are skipped. null = nothing to load.
 */
export function googleFontsHref(fonts: readonly (BrandFont | undefined)[]): string | null {
  const byFamily = new Map<string, Set<number>>();
  for (const f of fonts) {
    // An uploaded font (18j) loads from its own file, not Google Fonts.
    if (!f || f.file || !safeFamily(f.family)) continue;
    const set = byFamily.get(f.family) ?? new Set<number>();
    set.add(f.weight);
    byFamily.set(f.family, set);
  }
  if (!byFamily.size) return null;
  const params = [...byFamily]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([family, weights]) =>
        `family=${family.replace(/ /g, "+")}:wght@${[...weights].sort((a, b) => a - b).join(";")}`,
    );
  return `https://fonts.googleapis.com/css2?${params.join("&")}&display=swap`;
}

const added = new Set<string>();
const LOAD_TIMEOUT_MS = 4000;

/** Their own font files (18j), loaded once per file: a signed URL (an hour), then a FontFace on the page. */
const fileFaces = new Map<string, Promise<boolean>>();
function loadFileFont(f: BrandFont & { file: string }): Promise<boolean> {
  const key = `${f.file}|${f.family}`;
  let p = fileFaces.get(key);
  if (!p) {
    p = (async () => {
      const { data } = await supabase.storage.from("brand-assets").createSignedUrl(f.file, 3600);
      if (!data?.signedUrl || typeof FontFace === "undefined") return false;
      const face = new FontFace(f.family, `url(${data.signedUrl})`, { weight: "100 900" });
      await face.load();
      document.fonts.add(face);
      return true;
    })().catch(() => {
      fileFaces.delete(key);
      return false;
    });
    fileFaces.set(key, p);
  }
  return p;
}

/** What a set of fonts needs loading: the Google URL and the uploaded files (the hook's key). */
const fontsKey = (fonts: readonly (BrandFont | undefined)[]) =>
  [
    googleFontsHref(fonts) ?? "",
    ...fonts.flatMap((f) => (f?.file && safeFamily(f.family) ? [`${f.family}@${f.file}`] : [])),
  ]
    .filter(Boolean)
    .join("|");

/**
 * Add the Google Fonts stylesheet (once per URL) and wait until every font can draw, or 4 s pass.
 * Resolves true when all loaded, false on timeout / failure (callers still draw, with the fallback).
 */
export async function loadBrandFonts(fonts: readonly (BrandFont | undefined)[]): Promise<boolean> {
  const href = googleFontsHref(fonts);
  const files = fonts.filter(
    (f): f is BrandFont & { file: string } => !!f?.file && safeFamily(f.family),
  );
  if ((!href && !files.length) || typeof document === "undefined") return true;
  const fromFiles = Promise.all(files.map(loadFileFont)).then((ok) => ok.every(Boolean));
  if (href && !added.has(href)) {
    added.add(href);
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  }
  const wanted = fonts.filter((f): f is BrandFont => !!f && safeFamily(f.family));
  const all = Promise.all([
    fromFiles,
    ...wanted.map((f) =>
      fromFiles
        .then(() => document.fonts.load(`${f.weight} 1em "${f.family}"`))
        .then((list) => list.length > 0)
        .catch(() => false),
    ),
  ]).then((ok) => ok.every(Boolean));
  const timeout = new Promise<boolean>((resolve) =>
    window.setTimeout(() => resolve(false), LOAD_TIMEOUT_MS),
  );
  return Promise.race([all, timeout]);
}

/** true once the fonts are ready (or gave up after 4 s): previews show then, never in a fallback flash. */
export function useBrandFonts(fonts: readonly (BrandFont | undefined)[]): boolean {
  const key = fontsKey(fonts);
  const [ready, setReady] = useState<{ key: string; done: boolean }>({ key: "", done: !key });
  useEffect(() => {
    let live = true;
    if (!key) return;
    void loadBrandFonts(fonts).then(() => {
      if (live) setReady({ key, done: true });
    });
    return () => {
      live = false;
    };
    // `fonts` is described by `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return !key || (ready.key === key && ready.done);
}

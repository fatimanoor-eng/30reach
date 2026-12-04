// Starter looks (Figma 18f): six ready-made looks designed by the team, previewed with the client's logo
// and name. Colours read from the 18f frame; fonts are the real Google Fonts (Figma uses stand-ins).
import type { BrandFonts, StarterLookId, Swatch } from "./brand-rules";

export type StarterLook = {
  id: StarterLookId;
  name: string;
  palette: Swatch[];
  fonts: BrandFonts;
  /** The preview's headline: Bold shouts. */
  headline: string;
  upper?: boolean;
};

const font = (family: string, weight: number) => ({ family, weight });

export const STARTER_LOOKS: StarterLook[] = [
  {
    id: "clean",
    name: "Clean",
    palette: [
      { role: "text", hex: "#0B0B0C" },
      { role: "bg", hex: "#FFFFFF" },
      { role: "accent", hex: "#3457BA" },
    ],
    fonts: { heading: font("Inter", 500), body: font("Inter", 400) },
    headline: "Your headline goes right here",
  },
  {
    id: "bold",
    name: "Bold",
    palette: [
      { role: "text", hex: "#FFFFFF" },
      { role: "bg", hex: "#0B0B0C" },
      { role: "accent", hex: "#F4EB02" },
    ],
    fonts: { heading: font("Archivo Black", 400), body: font("Inter", 400) },
    headline: "Say it loud.",
    upper: true,
  },
  {
    id: "warm",
    name: "Warm",
    palette: [
      { role: "text", hex: "#2B2420" },
      { role: "bg", hex: "#F4F1EA" },
      { role: "accent", hex: "#E07A5F" },
    ],
    fonts: { heading: font("Fraunces", 500), body: font("Inter Tight", 400) },
    headline: "Your headline goes right here",
  },
  {
    id: "playful",
    name: "Playful",
    palette: [
      { role: "text", hex: "#1B1B1B" },
      { role: "bg", hex: "#FAD7FF" },
      { role: "accent", hex: "#F8678F" },
    ],
    fonts: { heading: font("Bricolage Grotesque", 600), body: font("DM Sans", 400) },
    headline: "Your headline goes right here",
  },
  {
    id: "editorial",
    name: "Editorial",
    palette: [
      { role: "text", hex: "#111111" },
      { role: "bg", hex: "#EDEAE4" },
      { role: "accent", hex: "#111111" },
    ],
    fonts: { heading: font("Playfair Display", 500), body: font("Source Sans 3", 400) },
    headline: "Your headline goes right here",
  },
  {
    id: "minimal",
    name: "Minimal",
    palette: [
      { role: "text", hex: "#222222" },
      { role: "bg", hex: "#F7F7F5" },
      { role: "accent", hex: "#9AA3AB" },
    ],
    fonts: { heading: font("DM Sans", 500), body: font("DM Sans", 400) },
    headline: "Your headline goes right here",
  },
];

export const starterLook = (id: string | null | undefined) =>
  STARTER_LOOKS.find((l) => l.id === id);

/** 18f font line: "Fraunces · Inter Tight" (Bricolage Grotesque → "Bricolage", like Figma). */
export function lookFontsLabel(look: StarterLook): string {
  const short = (f: string) =>
    f.replace(" Grotesque", "").replace(" Display", "").replace(/ \d+$/, "");
  return `${short(look.fonts.heading.family)} · ${short(look.fonts.body.family)}`;
}

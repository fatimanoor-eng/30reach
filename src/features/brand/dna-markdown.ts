// Design DNA as Markdown (3 Dec 2026): "Copy" and "Download .md" on the Design DNA section, for pasting into
// docs, Figma notes or another AI tool. Pure: tested in dna-markdown.test.ts.
import type { Brand } from "./brand-rules";
import { type DesignDna, radiusLabel } from "./dna-api";

const ROLE_NAME: Record<string, string> = {
  text: "Text",
  bg: "Background",
  primary: "Primary",
  accent: "Accent",
  extra: "Extra",
};

/** Table cells: no line breaks, pipes escaped. */
const cell = (s: string) => s.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
const list = (items: readonly string[]) => items.map((x) => `- ${x.trim()}`).join("\n");

export function dnaMarkdown(
  dna: DesignDna,
  o: { brandName: string; palette?: Brand["palette"]; fonts?: Brand["fonts"] },
): string {
  const out: string[] = [`# ${o.brandName} · Design DNA`, "", dna.summary.trim()];

  out.push(
    "",
    "## Type scale",
    "",
    "| Role | Size | Weight | Notes |",
    "| --- | --- | --- | --- |",
  );
  for (const s of dna.type.scale) {
    const notes = [
      s.case === "upper" ? "caps" : s.case === "title" ? "title case" : "",
      s.tracking && s.tracking !== "normal" ? `${s.tracking} tracking` : "",
    ]
      .filter(Boolean)
      .join(", ");
    out.push(`| ${cell(s.role)} | ${Math.round(s.size)} px | ${s.weight} | ${cell(notes)} |`);
  }
  const fonts = [
    o.fonts?.heading?.family && `Headings: ${o.fonts.heading.family}`,
    o.fonts?.body?.family && `Body: ${o.fonts.body.family}`,
  ].filter(Boolean);
  if (fonts.length) out.push("", fonts.join(" · "));
  if (dna.type.hierarchy.trim()) out.push("", dna.type.hierarchy.trim());

  if (o.palette?.length) {
    out.push(
      "",
      "## Colours",
      "",
      list(o.palette.map((c) => `${ROLE_NAME[c.role] ?? c.role}: ${c.hex}`)),
    );
  }

  out.push(
    "",
    "## Spacing",
    "",
    `${dna.spacing.base} px base. ${dna.spacing.rhythm.trim()}`.trim(),
  );
  out.push(
    "",
    "## Corners",
    "",
    `Small ${radiusLabel(dna.radii.small)} · large ${radiusLabel(dna.radii.large)}${dna.radii.style.trim() ? ` · ${dna.radii.style.trim()}` : ""}`,
  );
  if (dna.composition.length) out.push("", "## Layouts", "", list(dna.composition));
  if (dna.do.length) out.push("", "## Do", "", list(dna.do));
  if (dna.dont.length) out.push("", "## Don’t", "", list(dna.dont));

  const img = dna.imageStyle;
  if (img.recipe.trim()) {
    out.push("", "## Image style", "", img.recipe.trim());
    const more = [
      img.lighting.trim() && `Lighting: ${img.lighting.trim()}`,
      img.subjects.trim() && `Subjects: ${img.subjects.trim()}`,
      img.treatment.trim() && `Treatment: ${img.treatment.trim()}`,
    ].filter((x): x is string => !!x);
    if (more.length) out.push("", list(more));
  }

  const from = [
    dna.from.screenshot && "their homepage screenshot",
    dna.from.css && "its CSS",
    "the brand’s colours and fonts",
  ].filter(Boolean);
  const day = dna.madeAt ? new Date(dna.madeAt).toISOString().slice(0, 10) : "";
  out.push("", `_Written by Blip from ${from.join(", ")}${day ? ` on ${day}` : ""}._`, "");
  return out.join("\n");
}

/** "30reach-acme-studio-design-dna.md" */
export const dnaFileName = (slug: string | undefined) =>
  `30reach-${(slug || "client").replace(/[^a-z0-9-]+/gi, "-").toLowerCase()}-design-dna.md`;

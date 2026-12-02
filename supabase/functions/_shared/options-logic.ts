// Studio S2: "Make options" (19b, 19d). Pure: the prompt, schema and checks for make-options; tested in
// options-logic.test.ts. Groq writes the words; layouts, styles and alt text are chosen in code.
import { clip, healthRedFlags } from "./ai-logic.ts";

const S = { type: "string" };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const OPTIONS_SCHEMA = {
  name: "post_options",
  schema: obj({
    pillar: S,
    headlines: { type: "array", items: S },
    small: S,
    label: S,
    number_value: S,
    number_label: S,
    points: { type: "array", items: S },
  }),
};

export type OptionsInput = {
  client: string;
  title: string;
  hook: string;
  caption: string;
  platform: string;
  format: "post" | "carousel" | "story" | "document" | "cover";
  voice: string;
  traits: string[];
  use: string[];
  avoid: string[];
  pillars: string[];
};

export function optionsSystem(o: { client: string; rules: string; today: string }): string {
  return [
    `${o.today} You write the words for a social post's design for ${o.client}. Facts: Breakthirty is a social media agency; 30reach is its tool; you are Blip. Answer in JSON only.`,
    "Write in the client's voice (<voice>), never use its words to avoid, and keep every content rule. No medical or results claims, no hype, no emojis, no hashtags.",
    o.rules,
    "- headlines: exactly 4 different headlines for the first slide, each ≤ 60 characters, plain and specific (a statement, a myth to bust, a question, a number). Base them on the card.",
    "- small: a 1–2 word line under the headline for a carousel cover ('Swipe'), else ''.",
    "- label: a 1-word label above a myth / quote headline ('Myth', 'Fact', 'Real talk'), else ''.",
    "- number_value / number_label: a real number from the card (e.g. '12+' / 'weeks before most people see steady results') only if the card gives one, else ''.",
    "- points: for a carousel or document, 3–5 short points (≤ 90 characters each), one per slide, in order; else [].",
    "- pillar: the name of the client's content pillar this post fits (from <pillars>), else ''.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function optionsUser(o: OptionsInput): string {
  return [
    `<card platform="${o.platform}" format="${o.format}">`,
    `Title: ${o.title}`,
    o.hook ? `Hook: ${o.hook}` : "",
    o.caption ? `Caption: ${o.caption}` : "",
    "</card>",
    `<voice>${o.voice}${o.traits.length ? ` (${o.traits.join(", ")})` : ""}${o.use.length ? `. Words they use: ${o.use.join(", ")}` : ""}${o.avoid.length ? `. Words to avoid: ${o.avoid.join(", ")}` : ""}</voice>`,
    `<pillars>${o.pillars.join(" · ")}</pillars>`,
  ]
    .filter(Boolean)
    .join("\n");
}

export type OptionText = {
  pillar: string;
  headlines: string[];
  small: string;
  label: string;
  number: { value: string; label: string } | null;
  points: string[];
};

const words = (v: unknown, max: number) =>
  typeof v === "string"
    ? clip(
        v
          .replace(/\s+/g, " ")
          .trim()
          .replace(/^["“]|["”]$/g, ""),
        max,
      )
    : "";

/**
 * Groq's answer → the words for the options. Headlines with a red flag (results promised, "cure"…) are
 * dropped when others remain; at least 2 headlines or it isn't an answer. `wantPoints`: carousel / document.
 */
export function validateOptions(
  raw: unknown,
  o: { pillars: readonly string[]; wantPoints: boolean; avoid: readonly string[] },
): OptionText | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const banned = (t: string) =>
    healthRedFlags(t).length > 0 ||
    o.avoid.some((w) => w && t.toLowerCase().includes(w.toLowerCase()));
  const all = (Array.isArray(r.headlines) ? r.headlines : [])
    .map((h) => words(h, 80))
    .filter(Boolean)
    .filter((h, i, list) => list.findIndex((x) => x.toLowerCase() === h.toLowerCase()) === i);
  const clean = all.filter((h) => !banned(h));
  const headlines = (clean.length >= 2 ? clean : all).slice(0, 4);
  if (headlines.length < 2) return null;
  const points = o.wantPoints
    ? (Array.isArray(r.points) ? r.points : [])
        .map((p) => words(p, 110))
        .filter((p) => p && !banned(p))
        .slice(0, 5)
    : [];
  if (o.wantPoints && points.length < 2) return null;
  const pillar = words(r.pillar, 40);
  const value = words(r.number_value, 8);
  const label = words(r.number_label, 90);
  return {
    pillar: o.pillars.find((p) => p.toLowerCase() === pillar.toLowerCase()) ?? "",
    headlines,
    small: words(r.small, 20),
    label: words(r.label, 14),
    number: value && /\d/.test(value) && label ? { value, label } : null,
    points,
  };
}

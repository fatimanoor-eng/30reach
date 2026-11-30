// @mentions in comments (Notifications N2, Figma 20b / M25). Pure; tested in mentions.test.ts.
// A mention is "@" + a person's label: their first name, or their full name when two active people share
// a first name. Picking someone from the list records their id; only picks whose "@label" is still in the
// text when posting are sent (deleting the text drops the mention).

export type Mentionable = { id: string; label: string; name: string; email: string };

type Person = { id: string; full_name: string | null; email: string; disabled_at?: string | null };

const firstName = (p: Person) =>
  p.full_name?.trim().split(/\s+/)[0] || p.email.split("@")[0] || "Someone";

/** Active people other than you, with labels that are unique among them. Sorted by name. */
export function mentionables(people: Person[], meId: string | null | undefined): Mentionable[] {
  const active = people.filter((p) => !p.disabled_at && p.id !== meId);
  const counts = new Map<string, number>();
  for (const p of active) {
    const f = firstName(p).toLowerCase();
    counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return active
    .map((p) => {
      const first = firstName(p);
      const label =
        (counts.get(first.toLowerCase()) ?? 0) > 1 && p.full_name?.trim()
          ? p.full_name.trim().replace(/\s+/g, " ")
          : first;
      return { id: p.id, label, name: p.full_name?.trim() || first, email: p.email };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The "@query" being typed at the caret, if any: "@" at the start or after a space / newline / "(",
 * then up to 30 characters without a newline. A space inside is allowed so "@Ryan L" can narrow to a full
 * name; a space at the end closes it.
 */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/[\s(]/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  // A trailing space ends it: after "@Ryan " (a pick, or typed) the list stays closed.
  if (query.length > 30 || /\n/.test(query) || /\s$/.test(query)) return null;
  return { start: at, query };
}

/** People matching the query: label / name / email starting with it, or any word of the name. */
export function matchPeople(people: Mentionable[], query: string, limit = 5): Mentionable[] {
  const q = query.trim().toLowerCase();
  if (!q) return people.slice(0, limit);
  return people
    .filter(
      (p) =>
        p.label.toLowerCase().startsWith(q) ||
        p.name.toLowerCase().startsWith(q) ||
        p.email.toLowerCase().startsWith(q) ||
        p.name
          .toLowerCase()
          .split(/\s+/)
          .some((w) => w.startsWith(q)),
    )
    .slice(0, limit);
}

/** Replace "@query" (from `start` to the caret) with "@Label " and return the new text and caret. */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  label: string,
): { text: string; caret: number } {
  const insert = `@${label} `;
  const after = text.slice(caret).replace(/^ /, "");
  return { text: text.slice(0, start) + insert + after, caret: start + insert.length };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tokenRe = (label: string) => new RegExp(`(^|[\\s(])@${escape(label)}(?![\\p{L}\\p{N}])`, "u");

/** The ids of picked people whose "@Label" is still in the text (each once). */
export function mentionedIds(text: string, picked: Pick<Mentionable, "id" | "label">[]): string[] {
  const ids = new Set<string>();
  for (const p of picked) if (tokenRe(p.label).test(text)) ids.add(p.id);
  return [...ids];
}

/**
 * A comment split into plain text and mentions, for highlighting: the labels of the people it mentioned
 * (longest first, so "@Ryan Lee" wins over "@Ryan").
 */
export function mentionParts(body: string, labels: string[]): { text: string; mention: boolean }[] {
  const sorted = [...new Set(labels.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!sorted.length) return [{ text: body, mention: false }];
  const re = new RegExp(`(^|[\\s(])(@(?:${sorted.map(escape).join("|")}))(?![\\p{L}\\p{N}])`, "gu");
  const parts: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const m of body.matchAll(re)) {
    const at = m.index + m[1].length;
    if (at > last) parts.push({ text: body.slice(last, at), mention: false });
    parts.push({ text: m[2], mention: true });
    last = at + m[2].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last), mention: false });
  return parts;
}

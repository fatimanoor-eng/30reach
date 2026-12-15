// "Copy for Slack" (Figma 25c): a frozen report as Slack text. *bold* headings, • bullets, <url|link> links (Slack's
// own link format). Pure; tested in report-slack.test.ts.
import { type FrozenReport, SECTION } from "./report-data";
import { formatDuration, PLATFORM_LABEL, weekLabel } from "./report-rules";

export type SlackLength = "full" | "numbers";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Slack treats & < > as markup: escape them in our text (links are added separately). */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export function slackText(r: FrozenReport, length: SlackLength = "full"): string {
  const n = r.numbers;
  const lines: string[] = [`*Community · ${esc(r.client)} · ${weekLabel(r.week)}*`];
  const head = [
    plural(n.replies, "reply", "replies"),
    plural(n.platforms.length, "platform"),
    plural(n.highlights, "highlight"),
  ];
  if (n.repliedToUs) head.push(`${n.repliedToUs} replied to us`);
  // Only the total, and only when the team chose to show hours to the client.
  if (r.showHours && n.minutes) head.push(`${formatDuration(n.minutes)} of work`);
  lines.push(head.join(" · "));
  if (n.platforms.length)
    lines.push(n.platforms.map((p) => `${PLATFORM_LABEL[p.platform]} ${p.count}`).join(" · "));
  if (length === "numbers") return lines.join("\n");

  if (r.highlights.length) {
    lines.push("", `*${SECTION.highlights}*`);
    for (const h of r.highlights) {
      const about = cut(oneLine(h.quote || h.reply), 90);
      let line = `• ${esc(h.where)}: ${esc(about)}`;
      if (h.outcome) line += `. ${esc(cut(oneLine(h.outcome), 120))}`;
      if (h.url) line += ` <${h.url.replace(/[<>|]/g, encodeURIComponent)}|link>`;
      lines.push(line);
    }
  }
  if (r.themes.length) {
    lines.push("", `*${SECTION.themes}*`);
    for (const t of r.themes) lines.push(`• ${esc(t.title)}`);
  }
  const ideas = r.ideas.length ? r.ideas : [];
  if (r.rising.length || ideas.length) {
    lines.push("", `*${SECTION.ideas}*`);
    if (r.rising.length)
      lines.push(
        `• Searches on the rise: ${r.rising.map((x) => `${esc(x.query)} (${x.growth})`).join(", ")}`,
      );
    for (const i of ideas) lines.push(`• Post idea: ${esc(i)}`);
  }
  if (r.next) {
    lines.push("", `*${SECTION.next}*`);
    for (const l of r.next
      .split("\n")
      .map((x) => x.replace(/^\s*[•\-*]\s*/, "").trim())
      .filter(Boolean))
      lines.push(`• ${esc(l)}`);
  }
  return lines.join("\n");
}

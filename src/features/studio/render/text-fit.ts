// Studio S1: fitting words into a box. Measured with the real, loaded font (canvas measureText in the
// browser; a stand-in in tests), wrapped at word boundaries, and shrunk until it fits. The same code re-fits
// a post for other sizes later (19l).

export type FontSpec = { family: string; weight: number; size: number };
/** Width of `text` set in `font`, in px. */
export type Measure = (text: string, font: FontSpec) => number;

/**
 * Words into lines no wider than `width` (greedy). A word too long for a line on its own is broken by
 * characters, so nothing runs off the edge. Line breaks in the text are kept.
 */
export function wrap(text: string, width: number, font: FontSpec, measure: Measure): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next, font) <= width) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      if (measure(word, font) <= width) {
        line = word;
        continue;
      }
      // One very long word: as many characters as fit per line.
      let part = "";
      for (const ch of word) {
        if (part && measure(part + ch, font) > width) {
          out.push(part);
          part = ch;
        } else part += ch;
      }
      line = part;
    }
    out.push(line);
  }
  // Leading / trailing empty lines from stray newlines don't count.
  while (out.length > 1 && !out[0]) out.shift();
  while (out.length > 1 && !out.at(-1)) out.pop();
  return out;
}

export type Fit = {
  size: number;
  lines: string[];
  /** Height of the block: lines × size × line height. */
  height: number;
  /** false: even at the smallest size it didn't fit (the last line ends in "…"). */
  fits: boolean;
};

/**
 * The biggest size (from `max` down to `min`, in `step`s) at which the text wraps into ≤ `maxLines` lines
 * that fit `height`. At `min` it still doesn't fit → the lines are cut and the last one ends in "…".
 */
export function fitText(
  text: string,
  box: {
    width: number;
    height: number;
    family: string;
    weight: number;
    max: number;
    min: number;
    lineHeight: number;
    maxLines?: number;
    step?: number;
  },
  measure: Measure,
): Fit {
  const step = box.step ?? 2;
  const maxLines = box.maxLines ?? 99;
  for (let size = box.max; size >= box.min; size -= step) {
    const font = { family: box.family, weight: box.weight, size };
    const lines = wrap(text, box.width, font, measure);
    const height = lines.length * size * box.lineHeight;
    if (lines.length <= maxLines && height <= box.height)
      return { size, lines, height, fits: true };
  }
  const font = { family: box.family, weight: box.weight, size: box.min };
  const all = wrap(text, box.width, font, measure);
  const room = Math.max(1, Math.min(maxLines, Math.floor(box.height / (box.min * box.lineHeight))));
  const lines = all.slice(0, room);
  if (all.length > room) {
    let last = lines[room - 1];
    while (last && measure(`${last}…`, font) > box.width) last = last.slice(0, -1);
    lines[room - 1] = `${last.trimEnd()}…`;
  }
  return { size: box.min, lines, height: lines.length * box.min * box.lineHeight, fits: false };
}

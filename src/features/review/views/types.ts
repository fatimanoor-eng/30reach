import type { PreviewMedia } from "../identity";
import type { FormatId, LinkCard, Poll } from "../review-formats";

export type { PreviewView } from "../review-formats";

export type PreviewThreadPart = { text: string; media: PreviewMedia[] };

export type ViewProps = {
  /** This platform's caption (its own edit, else the main caption). */
  caption: string;
  media: PreviewMedia[];
  /** The other posts in the same review link (their covers), for the profile grid. */
  others: PreviewMedia[];
  goesLiveAt: string | null;
  format: FormatId | null;
  poll: Poll | null;
  /** X thread parts 2 and on. */
  thread: PreviewThreadPart[];
  link: LinkCard | null;
};

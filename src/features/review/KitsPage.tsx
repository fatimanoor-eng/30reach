// Round D (15 Dec 2026): /review/kits, every phone kit screen side by side (Figma 8009:221 Instagram, 8012:210
// Facebook, 8013:220 X, 8014:245 LinkedIn, 8016:141 TikTok), to check the previews against the kits. Team only, and
// not in the sidebar or the More page. It uses the open client's name, handle, logo and bio, with sample pictures
// and a sample caption.
import { PageHeader } from "../../app/PageHeader";
import { ProfileGridContext, type ProfileGridState } from "./grid-context";
import { IdentityContext, type PreviewMedia, useTeamIdentity } from "./identity";
import { PlatformView } from "./PlatformViews";
import type { FormatId } from "./review-formats";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import type { PreviewView, ViewProps } from "./views/types";

/** Sample art only for this page: a dark photo-like ground with a light shape, numbered. */
function sample(n: number, w: number, h: number): PreviewMedia {
  const tones = ["#2b2620", "#3a3128", "#d9cbb8", "#1f2326", "#4a3d30", "#c9b79f"];
  const ground = tones[n % tones.length];
  const light = n % 3 === 2 ? "#2b2620" : "#e9dcc8";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${ground}"/><circle cx="${w * 0.62}" cy="${h * 0.42}" r="${Math.min(w, h) * 0.24}" fill="${light}" opacity="0.55"/><rect x="${w * 0.1}" y="${h * 0.72}" width="${w * 0.8}" height="${h * 0.06}" rx="${h * 0.03}" fill="${light}" opacity="0.35"/></svg>`;
  return {
    key: `sample-${n}-${w}x${h}`,
    type: "image",
    url: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    width: w,
    height: h,
  };
}

const CAPTION =
  "What if the first line is the one that matters? Swipe to see the rest of the post, and why it works for the people who read it. #Sample #PhoneKit";

const carousel = Array.from({ length: 6 }, (_, i) => sample(i, 1080, 1350));
// Round F: the kits' profile screens show sample posts after this one (a still grid: the real one is per post).
const SAMPLE_GRID: ProfileGridState = {
  items: [
    { key: "this", date: "2026-12-28T17:00:00.000Z", media: null, caption: "", source: "this" },
    ...Array.from({ length: 8 }, (_, i) => ({
      key: `sample${i}`,
      date: `2026-12-${String(20 - i).padStart(2, "0")}T17:00:00.000Z`,
      media: sample(i + 1, 1080, 1440),
      caption: "A sample post from before this one.",
      source: "real" as const,
    })),
  ],
  fill: 0,
  followers: null,
  mode: "on",
  setMode: () => undefined,
  onLabel: "On 28 Dec",
  afterLabel: null,
  pulled: null,
};

type Kit = {
  platform: ReviewPlatform;
  node: string;
  format: FormatId;
  media: PreviewMedia[];
  views: PreviewView[];
  thread?: ViewProps["thread"];
};

const KITS: Kit[] = [
  {
    platform: "instagram",
    node: "8009:221",
    format: "carousel",
    media: carousel,
    views: ["feed", "profile", "opened"],
  },
  {
    platform: "facebook",
    node: "8012:210",
    format: "photos",
    media: carousel,
    views: ["feed", "profile", "opened"],
  },
  {
    platform: "x",
    node: "8013:220",
    format: "thread",
    media: [sample(0, 1600, 900)],
    views: ["feed", "profile", "opened"],
    thread: [
      {
        text: "The second post of the thread: the line on the left joins it to the next one.",
        media: [],
      },
      { text: "The third post closes the thread.", media: [] },
    ],
  },
  {
    platform: "linkedin",
    node: "8014:245",
    format: "image",
    media: [sample(2, 1200, 1200)],
    views: ["feed", "profile", "opened"],
  },
  {
    platform: "tiktok",
    node: "8016:141",
    format: "video",
    media: [sample(4, 1080, 1920)],
    views: ["feed", "profile"],
  },
];

const VIEW_NAME: Record<PreviewView, string> = {
  feed: "Feed",
  profile: "Profile",
  opened: "Opened",
  full: "Full screen",
};

export function KitsPage() {
  const identity = useTeamIdentity();
  return (
    <IdentityContext.Provider value={identity}>
      <ProfileGridContext.Provider value={SAMPLE_GRID}>
        <PageHeader
          title="Phone kits"
          crumbs={["Review", "Phone kits"]}
          description="Every platform preview, as in the Figma phone kits. Sample pictures; the name, logo and bio are this client’s."
        />
        <div className="flex flex-col gap-10">
          {KITS.map((k) => (
            <section key={k.platform} aria-label={`${REVIEW_PLATFORM_NAME[k.platform]} kit`}>
              <h2 className="mb-4 text-card">
                {REVIEW_PLATFORM_NAME[k.platform]}{" "}
                <span className="font-mono text-small text-muted">{k.node}</span>
              </h2>
              <div className="flex flex-wrap gap-8">
                {k.views.map((v) => (
                  <div
                    key={v}
                    data-testid={`kit-${k.platform}-${v}`}
                    className="flex w-75 flex-col gap-2"
                  >
                    <p className="text-small text-muted">
                      {v === "feed" && k.platform === "tiktok" ? "For You" : VIEW_NAME[v]}
                    </p>
                    <PlatformView
                      platform={k.platform}
                      view={v}
                      format={k.format}
                      caption={CAPTION}
                      media={k.media}
                      goesLiveAt="2026-12-28T17:00:00.000Z"
                      poll={null}
                      thread={k.thread ?? []}
                      link={null}
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </ProfileGridContext.Provider>
    </IdentityContext.Provider>
  );
}

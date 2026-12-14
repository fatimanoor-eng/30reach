// What the post looks like on each platform (22d, 22e; formats and current app UI 11 Dec; Round D phone kits
// 8009–8016, 15 Dec 2026), inside the phone. Built from the real photos, video and PDF pages; nothing is drawn as an
// image. What we don't have (counts, other accounts, a cover) is grey. One file per platform in ./views.
// Every platform has a profile view with this post outlined ("This post"); the profile's name, handle, logo, bio and
// website come from Client settings.
import type { ReviewPlatform } from "./review-rules";
import {
  FacebookPost,
  FacebookProfile,
  FacebookReel,
  FacebookStory,
  FacebookStoryFeed,
} from "./views/facebook";
import {
  InstagramPost,
  InstagramProfile,
  InstagramReel,
  InstagramStory,
  InstagramStoryFeed,
} from "./views/instagram";
import { LinkedInPost, LinkedInProfile } from "./views/linkedin";
import { TikTokPost, TikTokProfile } from "./views/tiktok";
import type { PreviewView, ViewProps } from "./views/types";
import { XPost, XProfile } from "./views/x";

export function PlatformView({
  platform,
  view,
  ...props
}: ViewProps & { platform: ReviewPlatform; view: PreviewView }) {
  const { format } = props;
  switch (platform) {
    case "instagram":
      if (format === "story")
        return view === "full" ? <InstagramStory {...props} /> : <InstagramStoryFeed />;
      if (format === "reel" && view === "full") return <InstagramReel {...props} />;
      return view === "profile" ? (
        <InstagramProfile {...props} />
      ) : (
        <InstagramPost {...props} opened={view === "opened"} />
      );
    case "tiktok":
      return view === "profile" ? <TikTokProfile {...props} /> : <TikTokPost {...props} />;
    case "facebook":
      if (format === "story")
        return view === "full" ? <FacebookStory {...props} /> : <FacebookStoryFeed {...props} />;
      if (format === "reel" && view === "full") return <FacebookReel {...props} />;
      return view === "profile" ? (
        <FacebookProfile {...props} />
      ) : (
        <FacebookPost {...props} opened={view === "opened"} />
      );
    case "x":
      return view === "profile" ? (
        <XProfile {...props} />
      ) : (
        <XPost {...props} opened={view === "opened"} />
      );
    case "linkedin":
      return view === "profile" ? (
        <LinkedInProfile {...props} />
      ) : (
        <LinkedInPost {...props} opened={view === "opened"} />
      );
  }
}

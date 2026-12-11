// What the post looks like on each platform (22d, 22e; formats and current app UI 11 Dec), inside the phone.
// Built from the real photos, video and PDF pages; nothing is drawn as an image. Text we don't have (follower
// counts, other accounts) is grey bars. One file per platform in ./views.
import type { ReviewPlatform } from "./review-rules";
import { FacebookPost, FacebookReel, FacebookStory, FacebookStoryFeed } from "./views/facebook";
import {
  InstagramGrid,
  InstagramPost,
  InstagramReel,
  InstagramStory,
  InstagramStoryFeed,
} from "./views/instagram";
import { LinkedInPost } from "./views/linkedin";
import { TikTokGrid, TikTokPost } from "./views/tiktok";
import type { PreviewView, ViewProps } from "./views/types";
import { XPost } from "./views/x";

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
      return view === "grid" ? (
        <InstagramGrid {...props} />
      ) : (
        <InstagramPost {...props} opened={view === "opened"} />
      );
    case "tiktok":
      return view === "grid" ? (
        <TikTokGrid {...props} />
      ) : (
        <TikTokPost {...props} opened={view === "opened"} />
      );
    case "facebook":
      if (format === "story")
        return view === "full" ? <FacebookStory {...props} /> : <FacebookStoryFeed {...props} />;
      if (format === "reel" && view === "full") return <FacebookReel {...props} />;
      return <FacebookPost {...props} opened={view === "opened"} />;
    case "x":
      return <XPost {...props} opened={view === "opened"} />;
    case "linkedin":
      return <LinkedInPost {...props} opened={view === "opened"} />;
  }
}

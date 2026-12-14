// Review page, Part 2 (11 Dec): the open post's Feedback, under the preview. What the client decided (or
// "Changed after approval"), the post's media with the client's pins, the thread (resolve / reopen each
// comment), and a reply from the team.
// Round B2 (14 Dec): the client decides per platform, so it lists each platform's decision; the pins are the ones
// left on the platform the preview shows (on its own media when it has some), and each comment says its platform.
import { useState } from "react";
import { Button } from "../../components/Button";
import { useToast } from "../../components/toast-context";
import { useCurrentUser } from "../../lib/auth/useCurrentUser";
import { FeedbackThread } from "./FeedbackThread";
import type { PreviewMedia } from "./identity";
import { type MediaPin, PinnedMedia } from "./PinnedMedia";
import {
  type ReviewComment,
  type ReviewPost,
  useAddTeamComment,
  useResolveComment,
} from "./review-api";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import { pinNumbers, shortAgo, STATUS_LABEL, STATUS_PILL } from "./review-share";
import { VERSION_STATUS_DOT, VERSION_STATUS_LABEL } from "./version-rules";
import { slidesOf } from "./views/shape";

export function TeamFeedback({
  clientId,
  post,
  comments,
  media,
  platform,
}: {
  clientId: string;
  post: ReviewPost;
  comments: ReviewComment[];
  /** The saved media of the platform the preview shows (its own, else the main media): the pins are on these. */
  media: PreviewMedia[];
  /** The platform the preview shows (null: none on yet). */
  platform: ReviewPlatform | null;
}) {
  const toast = useToast();
  const me = useCurrentUser();
  const reply = useAddTeamComment(clientId);
  const resolve = useResolveComment(clientId);
  const [text, setText] = useState("");
  const [slide, setSlide] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  // Pins left on this platform (or on the whole post, older notes).
  const here = comments.filter((c) => !c.platform || c.platform === platform);
  const numbers = pinNumbers(here);
  const pins: MediaPin[] = here
    .filter((c) => !c.resolved_at && c.pin_x != null && c.pin_y != null)
    .map((c) => ({ id: c.id, n: numbers.get(c.id)!, slide: c.slide, x: c.pin_x!, y: c.pin_y! }));
  const body = text.trim();
  const fail = (e: Error) => toast.show({ title: e.message, pose: "error" });

  const send = () => {
    if (!body || reply.isPending) return;
    reply.mutate(
      {
        post_id: post.id,
        author_name: me.name || "Breakthirty",
        body,
        platform: post.platforms.length > 1 ? platform : null,
      },
      { onSuccess: () => setText(""), onError: fail },
    );
  };

  return (
    <section
      aria-labelledby="team-feedback"
      className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="team-feedback" className="text-card">
          Feedback
        </h2>
        <span
          data-testid="client-status"
          className={`rounded-full px-2.5 py-0.5 text-small ${STATUS_PILL[post.client_status]}`}
        >
          {STATUS_LABEL[post.client_status]}
        </span>
      </div>
      {post.versions.length > 1 ? (
        <ul aria-label="Decisions" className="flex flex-col gap-1.5">
          {post.versions.map((v) => (
            <li
              key={v.platform}
              data-testid="version-decision"
              className="flex flex-wrap items-center gap-x-2 text-small"
            >
              <span
                aria-hidden="true"
                className={`size-1.5 rounded-full ${VERSION_STATUS_DOT[v.status]}`}
              />
              <span className="font-medium">{REVIEW_PLATFORM_NAME[v.platform]}</span>
              <span className="text-muted-strong">
                {v.changed_after_approval && v.status === "to_review"
                  ? "Changed after approval, to review again"
                  : v.status !== "to_review" && v.decided_by_name
                    ? `${VERSION_STATUS_LABEL[v.status]} by ${v.decided_by_name}${v.decided_at ? ` · ${shortAgo(v.decided_at)}` : ""}`
                    : VERSION_STATUS_LABEL[v.status]}
              </span>
            </li>
          ))}
        </ul>
      ) : post.changed_after_approval && post.client_status === "waiting" ? (
        <p className="rounded-control bg-tint-you px-3 py-2 text-small text-ink">
          Changed after approval. The client sees it as to review again.
        </p>
      ) : post.client_status !== "waiting" && post.decided_by_name ? (
        <p className="text-small text-muted-strong">
          {post.client_status === "approved" ? "Approved" : "Changes asked"} by{" "}
          {post.decided_by_name}
          {post.decided_at ? ` · ${shortAgo(post.decided_at)}` : ""}
        </p>
      ) : null}

      {pins.length > 0 && media.length > 0 && (
        <div className="mx-auto w-full max-w-90">
          <PinnedMedia
            media={media}
            slide={slide}
            onSlide={(s) => {
              setSlide(s);
              setActive(null);
            }}
            pins={pins}
            active={active}
            onPin={setActive}
          />
        </div>
      )}

      <FeedbackThread
        comments={comments}
        platforms={post.versions.length > 1}
        pins={numbers}
        active={active}
        many={slidesOf(media).length > 1}
        onPick={(c) => {
          setSlide(c.slide);
          setActive(c.id);
        }}
        onResolve={(c, resolved) => resolve.mutate({ id: c.id, resolved }, { onError: fail })}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <label htmlFor="team-reply" className="sr-only">
          Reply to the client
        </label>
        <textarea
          id="team-reply"
          rows={2}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder="Reply to the client…"
          className="min-h-11 flex-1 resize-y rounded-control border border-line bg-surface px-3.5 py-2.5 text-body-sm outline-none placeholder:text-muted focus:border-ink"
        />
        <Button type="submit" variant="secondary" disabled={!body || reply.isPending}>
          Reply
        </Button>
      </form>
    </section>
  );
}

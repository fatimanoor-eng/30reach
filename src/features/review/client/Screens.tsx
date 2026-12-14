// Review v2, Round E (15 Dec 2026): the client page's other screens.
//   IntroDialog  23g (8018:2): "What the client sees first: who it's from, how many posts, the 3 steps, Start." Once
//                per link on this device.
//   AllDone      23h (8018:327): "After the last decision: a thank-you with a summary of every post, and what happens
//                next."
//   EndedPage    23i (8018:450): "Expired, revoked or replaced: both logos, Blip, and one clear way to get a new link."
//                One email to both of us (src/lib/agency.ts), the link's name in the subject.
import { ChevronRight, Mail } from "lucide-react";
import { useEffect } from "react";
import { Button } from "../../../components/Button";
import { buttonClass } from "../../../components/button-class";
import { BlipIdle, BlipSuccess } from "../../../components/blip/BlipPoses";
import { useNativeModal } from "../../../components/useNativeModal";
import { NEW_LINK_CONTACTS, newLinkMailto } from "../../../lib/agency";
import { MediaView } from "../PhoneFrame";
import { postTitle, validUntil } from "../review-share";
import { datesLine, doneLine, introLength } from "./page-rules";
import type { EndedLink, PublicPost } from "./public-api";
import { BrandPair, type Brand, ClientTopBar } from "./TopBar";

const DOT: Record<PublicPost["client_status"], string> = {
  approved: "bg-fresh",
  changes: "bg-spark",
  waiting: "bg-line-dash",
};
const LINE: Record<PublicPost["client_status"], string> = {
  approved: "text-fresh",
  changes: "text-spark-text",
  waiting: "text-muted",
};

const cover = (post: PublicPost) => (post.own_media?.[post.platforms[0]] ?? post.media)[0];

export function IntroDialog({
  open,
  onStart,
  client,
  linkName,
  reviewer,
  posts,
}: {
  open: boolean;
  onStart: () => void;
  client: Brand;
  linkName: string;
  reviewer: string | null;
  posts: PublicPost[];
}) {
  const modal = useNativeModal(open, onStart);
  const first = reviewer?.trim().split(/\s+/)[0];
  const dates = datesLine(posts);
  const covers = posts
    .map(cover)
    .filter((m) => m && m.type !== "pdf")
    .slice(0, 4);
  const steps: [string, string][] = [
    ["Look", "in the feed, on the profile and opened"],
    ["Point", "click a spot or drag a box to leave a note"],
    ["Decide", "approve each platform, or ask for changes"],
  ];
  return (
    <dialog
      {...modal}
      aria-labelledby="intro-title"
      className="m-auto w-[calc(100%-2rem)] max-w-200 overflow-hidden rounded-dialog bg-surface text-ink shadow-xl"
    >
      <div className="grid md:grid-cols-[20.5rem_1fr]">
        <div className="relative hidden flex-col items-center justify-center bg-bg px-6 py-10 md:flex">
          <div aria-hidden="true" className="relative h-52 w-60">
            {covers.map((m, i) => (
              <span
                key={i}
                className="absolute top-1/2 left-1/2 h-40 w-32 overflow-hidden rounded-card border-4 border-white bg-soft shadow-lg"
                style={{
                  transform: `translate(-50%, -50%) translateX(${(i - (covers.length - 1) / 2) * 36}px) rotate(${(i - (covers.length - 1) / 2) * 7}deg)`,
                }}
              >
                <MediaView media={m!} className="size-full" />
              </span>
            ))}
          </div>
          <p className="mt-8 flex items-center gap-2 rounded-full bg-surface px-3.5 py-1.5 text-small font-medium">
            <span aria-hidden="true" className="size-2 rounded-full bg-fresh" />
            {introLength(posts.length)}
          </p>
        </div>
        <div className="flex flex-col gap-5 p-7 md:p-10">
          <BrandPair client={client} />
          <h2 id="intro-title" className="text-heading">
            {first ? `Hi ${first}, ${linkName} is ready for you` : `${linkName} is ready for you`}
          </h2>
          <p className="text-body-sm text-muted">
            {dates ? `Posts for ${dates}, each` : "Each post"} shown exactly as it will look on
            every platform.
            <span className="md:hidden"> {introLength(posts.length)}.</span>
          </p>
          <ol className="flex flex-col gap-3">
            {steps.map(([word, rest], i) => (
              <li key={word} className="flex items-center gap-3 text-body-sm">
                <span
                  aria-hidden="true"
                  className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-small font-semibold ${
                    i === 1 ? "bg-flash text-ink" : "bg-ink text-white"
                  }`}
                >
                  {i + 1}
                </span>
                <span>
                  <span className="font-medium">{word}</span>{" "}
                  <span className="text-muted">{rest}</span>
                </span>
              </li>
            ))}
          </ol>
          <Button
            fullWidth
            onClick={onStart}
            autoFocus
            icon={<ChevronRight size={16} aria-hidden="true" />}
            className="mt-2 flex-row-reverse"
          >
            Start with post 1
          </Button>
          <p className="text-small text-muted">
            No login needed. We’ll ask your name once, when you leave your first note.
          </p>
        </div>
      </div>
    </dialog>
  );
}

export function AllDone({
  posts,
  expiresAt,
  onAgain,
}: {
  posts: PublicPost[];
  expiresAt: string;
  onAgain: () => void;
}) {
  const changes = posts.filter((p) => p.client_status === "changes").length;
  const next =
    changes === 0
      ? "We’ve got your answers. Everything is approved and ready to go."
      : changes === 1
        ? "We’ve got your answers. We’ll fix the one you asked about and send it back to you."
        : `We’ve got your answers. We’ll fix the ${changes} you asked about and send them back to you.`;
  return (
    <main className="flex flex-1 items-start justify-center overflow-y-auto px-4 py-10 md:items-center">
      <section
        aria-labelledby="done-title"
        className="w-full max-w-116 rounded-dialog border border-line bg-surface px-6 py-8 text-center md:px-8 md:py-10"
      >
        <BlipSuccess settle className="mx-auto w-16" />
        <h1 id="done-title" className="mt-5 text-heading">
          That’s everything, thank you!
        </h1>
        <p className="mt-3 text-body-sm text-muted">{next}</p>
        <ul className="mt-6 divide-y divide-line rounded-card border border-line text-left">
          {posts.map((post) => {
            const line = doneLine(post);
            const m = cover(post);
            return (
              <li key={post.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="size-10 shrink-0 overflow-hidden rounded-[6px] bg-soft">
                  {m && m.type !== "pdf" && <MediaView media={m} className="size-full" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm font-medium">{postTitle(post)}</span>
                  <span className={`block text-small ${LINE[line.tone]}`}>{line.text}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${DOT[line.tone]}`}
                />
              </li>
            );
          })}
        </ul>
        <Button variant="secondary" onClick={onAgain} className="mt-6">
          Look through them again
        </Button>
        <p className="mt-4 text-small text-muted">
          You can come back to this link any time until {validUntil(expiresAt)}.
        </p>
      </section>
    </main>
  );
}

/** Revoked, expired or never a link (23i). */
export function EndedPage({ link, phone }: { link: EndedLink; phone: boolean }) {
  useEffect(() => {
    document.title = "Link ended · Breakthirty";
  }, []);
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <ClientTopBar
        client={link.client}
        progress={null}
        expiresAt={null}
        you={null}
        phone={phone}
      />
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <section className="w-full max-w-130 rounded-dialog border border-line bg-surface px-6 py-10 text-center md:px-11">
          <BlipIdle className="mx-auto w-16" />
          <h1 className="mt-4 text-heading">This link has ended</h1>
          <p className="mt-3 text-body-sm text-muted">
            It may have expired, or Breakthirty made a newer one. Ask us and we’ll send you the
            latest.
          </p>
          <a href={newLinkMailto(link.linkName)} className={buttonClass("primary", "mt-6")}>
            <Mail size={16} aria-hidden="true" />
            Ask Breakthirty for a new link
          </a>
          <p className="mt-4 text-small text-muted">
            {NEW_LINK_CONTACTS.map((email, i) => (
              <span key={email} className="block md:inline">
                {i > 0 && <span className="hidden md:inline"> · </span>}
                {email}
              </span>
            ))}
          </p>
        </section>
      </main>
    </div>
  );
}

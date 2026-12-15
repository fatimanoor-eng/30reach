// The phone the Review preview sits in, and what every platform view shares: the client's name, handle and logo,
// and a photo or video (videos play muted, on a loop).
// Round D (15 Dec 2026, phone kits 8009–8016): the kit's phone, 300 × 650 at most (it shrinks to fit): a thin bezel
// with an inner edge, the Dynamic Island, the status bar (9:41, signal, Wi-Fi, battery), the tab bar with the home
// indicator, and a screen that scrolls with no visible scrollbar. Full-screen views (`bleed`) run under the status
// bar, as on a real phone.
import { Image as ImageIcon, Volume2, VolumeX, Wifi } from "lucide-react";
import { type ReactNode, useContext, useEffect, useRef } from "react";
import { BarePhone } from "./phone-context";
import { initialsFor } from "../../lib/auth/domain";
import type { Identity, PreviewMedia } from "./identity";

const SIZE = { xs: "size-6", sm: "size-8", lg: "size-20" } as const;

/**
 * The client's logo (or initials) as the account picture. `className` sets the size (e.g. "size-8.5");
 * `ring`: Instagram's story ring; `square`: LinkedIn's company logo. `ringClassName` sizes the ring instead (the
 * picture then fills it), e.g. a share of the row on the narrower stage phones (Round E).
 */
export function BrandAvatar({
  who,
  size = "sm",
  className,
  ring = false,
  ringClassName,
  square = false,
}: {
  who: Identity;
  size?: keyof typeof SIZE;
  className?: string;
  ring?: boolean;
  ringClassName?: string;
  square?: boolean;
}) {
  const box = className ?? SIZE[size];
  const shape = square ? "rounded-xs" : "rounded-full";
  const img = who.logo ? (
    <img
      src={who.logo}
      alt=""
      className={`${box} shrink-0 ${shape} border border-line bg-surface object-contain`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${box} [container-type:inline-size] inline-flex shrink-0 items-center justify-center ${shape} bg-ink font-medium text-white`}
    >
      {/* Scales with the picture: 36 % of its width. */}
      <span style={{ fontSize: "36cqw" }}>{initialsFor(who.name, "")}</span>
    </span>
  );
  return ring ? (
    <span
      className={`inline-flex shrink-0 rounded-full bg-gradient-to-tr from-flash via-pop to-blue p-0.5 ${ringClassName ?? ""}`}
    >
      <span
        className={`inline-flex rounded-full bg-surface p-0.5 ${ringClassName ? "w-full" : ""}`}
      >
        {img}
      </span>
    </span>
  ) : (
    img
  );
}

/** A photo or video filling its box (the box sets the shape). Videos play muted unless `muted` is false. */
export function MediaView({
  media,
  className = "",
  muted = true,
}: {
  media: PreviewMedia | undefined;
  className?: string;
  muted?: boolean;
}) {
  if (media?.url && media.type === "video")
    return <PreviewVideo url={media.url} muted={muted} className={className} />;
  if (!media || !media.url)
    return (
      <span
        className={`flex items-center justify-center bg-soft text-muted ${className}`}
        aria-hidden="true"
      >
        <ImageIcon size={24} />
      </span>
    );
  return (
    <img src={media.url} alt="" draggable={false} className={`block object-cover ${className}`} />
  );
}

/**
 * A looping preview video. React only sets `muted` when the element is made, so a change is written to the element
 * (and it plays on, from where it was).
 */
function PreviewVideo({
  url,
  muted,
  className,
}: {
  url: string;
  muted: boolean;
  className: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = muted;
    if (!muted) void el.play().catch(() => undefined);
  }, [muted]);
  return (
    <video
      ref={ref}
      src={url}
      muted
      autoPlay
      loop
      playsInline
      aria-hidden="true"
      className={`block bg-ink object-cover ${className}`}
    />
  );
}

/**
 * Polish round (16 Dec 2026): the sound button on a preview video (videos start muted). 44 px to tap, a 28 px dot to
 * see. `place`: the shot's bottom right, or under the top bar on full-screen views (TikTok, Reels, Stories), where the
 * bottom has the caption and buttons.
 */
export function SoundToggle({
  muted,
  onToggle,
  place = "corner",
}: {
  muted: boolean;
  onToggle: () => void;
  place?: "corner" | "top";
}) {
  const Icon = muted ? VolumeX : Volume2;
  return (
    <button
      type="button"
      data-testid="sound-toggle"
      aria-label={muted ? "Turn sound on" : "Turn sound off"}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`absolute right-0.5 z-20 inline-flex size-11 items-center justify-center ${
        place === "top" ? "top-21" : "bottom-0.5"
      }`}
    >
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-ink/65 text-white">
        <Icon size={14} aria-hidden="true" />
      </span>
    </button>
  );
}

/** 9:41, the island, signal, Wi-Fi and battery (kit 8009:2). */
function StatusBar({ over }: { over: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`h-11.5 shrink-0 ${over ? "pointer-events-none absolute inset-x-0 top-0 z-20 text-white" : "relative"}`}
    >
      <span className="absolute top-4 left-7.5 text-body-sm leading-none font-semibold">9:41</span>
      <span className="absolute top-2.5 left-1/2 h-6.5 w-21.5 -translate-x-1/2 rounded-full bg-black" />
      <span className="absolute top-4.5 right-4.5 flex h-2.75 items-end gap-1.5">
        <span className="flex items-end gap-[1.5px]">
          {["h-1", "h-1.5", "h-2", "h-2.5"].map((h) => (
            <span key={h} className={`w-0.75 rounded-[1px] bg-current ${h}`} />
          ))}
        </span>
        <Wifi size={15} strokeWidth={2.75} className="-my-0.5" />
        <span className="relative h-2.75 w-5.5 rounded-[3px] border border-sidebar-text p-px">
          <span className="block h-full w-full rounded-[1.5px] bg-current" />
          <span className="absolute top-1/2 -right-0.75 h-1 w-0.5 -translate-y-1/2 rounded-r-full bg-sidebar-text" />
        </span>
      </span>
    </div>
  );
}

/** The home indicator (kit: 110 × 4, 6 px from the bottom). */
export function HomeIndicator({ dark = false }: { dark?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute bottom-1.5 left-1/2 z-20 h-1 w-27.5 -translate-x-1/2 rounded-full ${dark ? "bg-white" : "bg-ink"}`}
    />
  );
}

/** The phone: status bar, a screen that scrolls, and the app's bar pinned to the bottom. */
export function PhoneFrame({
  label,
  dark = false,
  bleed = false,
  bottom,
  children,
}: {
  label: string;
  dark?: boolean;
  /** The screen runs under the status bar (full-screen video, stories). */
  bleed?: boolean;
  bottom?: ReactNode;
  children: ReactNode;
}) {
  const bare = useContext(BarePhone);
  // Round E (23j): on the client's phone layout the screen is shown on its own: no bezel, status bar or tab bar.
  if (bare)
    return (
      <figure
        aria-label={label}
        className={`relative mx-auto aspect-[30/65] w-full overflow-hidden rounded-card border border-line ${
          dark ? "bg-ink text-white" : "bg-surface text-ink"
        }`}
      >
        <div
          data-testid="phone-screen"
          className="relative size-full [scrollbar-width:none] overflow-y-auto overscroll-contain [&::-webkit-scrollbar]:hidden"
        >
          {children}
        </div>
      </figure>
    );
  return (
    <figure
      aria-label={label}
      className="mx-auto aspect-[30/65] w-full max-w-75 rounded-phone bg-bezel p-0.5 shadow-lg"
    >
      <div className="size-full rounded-phone-inner bg-sidebar p-1.25">
        <div
          className={`relative flex size-full flex-col overflow-hidden rounded-phone-screen ${
            dark ? "bg-ink text-white" : "bg-surface text-ink"
          }`}
        >
          <StatusBar over={bleed} />
          {/* Scrolls like a real phone: no visible scrollbar. */}
          <div
            data-testid="phone-screen"
            className="relative min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto overscroll-contain [&::-webkit-scrollbar]:hidden"
          >
            {children}
          </div>
          {bottom}
          {!bottom && <HomeIndicator dark={dark} />}
        </div>
      </div>
    </figure>
  );
}

/** Grey bars standing in for what we don't have (follower counts, likes, other accounts' names). */
export function Placeholder({
  className = "",
  dark = false,
}: {
  className?: string;
  dark?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block rounded-full align-middle ${dark ? "bg-white/30" : "bg-soft"} ${className}`}
    />
  );
}

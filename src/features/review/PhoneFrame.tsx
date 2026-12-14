// The phone the Review preview sits in (22d / 22e), and what every platform view shares: the client's name,
// handle and logo, and a photo or video (videos play muted, on a loop).
import { Image as ImageIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "../../components/Avatar";
import { initialsFor } from "../../lib/auth/domain";
import type { Identity, PreviewMedia } from "./identity";

export function BrandAvatar({
  who,
  size = "sm",
  ring = false,
}: {
  who: Identity;
  size?: "xs" | "sm" | "lg";
  ring?: boolean;
}) {
  const box = size === "lg" ? "size-20" : size === "xs" ? "size-6" : "size-8";
  const img = who.logo ? (
    <img
      src={who.logo}
      alt=""
      className={`${box} shrink-0 rounded-full border border-line bg-surface object-contain`}
    />
  ) : (
    <span className={`${box} inline-flex shrink-0 items-center justify-center`}>
      <Avatar
        initials={initialsFor(who.name, "")}
        tone="user"
        size={size === "lg" ? "lg" : size === "xs" ? "sm" : "md"}
      />
    </span>
  );
  return ring ? (
    <span className="inline-flex shrink-0 rounded-full bg-gradient-to-tr from-flash via-pop to-blue p-0.5">
      <span className="inline-flex rounded-full bg-surface p-0.5">{img}</span>
    </span>
  ) : (
    img
  );
}

/** A photo or video filling its box (the box sets the shape). */
export function MediaView({
  media,
  className = "",
}: {
  media: PreviewMedia | undefined;
  className?: string;
}) {
  if (!media || !media.url)
    return (
      <span
        className={`flex items-center justify-center bg-soft text-muted ${className}`}
        aria-hidden="true"
      >
        <ImageIcon size={24} />
      </span>
    );
  if (media.type === "video")
    return (
      <video
        src={media.url}
        muted
        autoPlay
        loop
        playsInline
        aria-hidden="true"
        className={`block bg-ink object-cover ${className}`}
      />
    );
  return <img src={media.url} alt="" className={`block object-cover ${className}`} />;
}

/** The phone: status bar, a screen that scrolls, and an optional bar pinned to the bottom. */
export function PhoneFrame({
  label,
  dark = false,
  bottom,
  children,
}: {
  label: string;
  dark?: boolean;
  bottom?: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure
      aria-label={label}
      className={`mx-auto flex aspect-[30/73] w-full max-w-75 flex-col overflow-hidden rounded-sheet border-6 border-ink shadow-sm ${
        dark ? "bg-ink text-white" : "bg-surface text-ink"
      }`}
    >
      <div
        aria-hidden="true"
        className="flex shrink-0 items-center justify-between px-6 pt-2.5 pb-1.5 text-small font-medium"
      >
        <span>9:41</span>
        <span className="h-5 w-20 rounded-full bg-ink" />
        <span className="flex items-center gap-1">
          <span className="flex items-end gap-px">
            <span className="h-1 w-0.5 rounded-full bg-current" />
            <span className="h-1.5 w-0.5 rounded-full bg-current" />
            <span className="h-2 w-0.5 rounded-full bg-current" />
          </span>
          <span className="h-2.5 w-5 rounded-sm border border-current p-px">
            <span className="block h-full w-3/4 rounded-xs bg-current" />
          </span>
        </span>
      </div>
      {/* Scrolls like a real phone: no visible scrollbar. */}
      <div className="relative min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
      {bottom}
    </figure>
  );
}

/** Grey bars standing in for text we don't have (follower counts, other accounts' names). */
export function Placeholder({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block rounded-full bg-soft ${className}`} />;
}
